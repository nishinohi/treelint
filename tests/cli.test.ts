import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { addFiles, commitAll, createProject, git } from "./helpers.ts";

// These tests run the built file, because bundling is part of what can break.
const CLI = resolve("dist/cli.js");
const run = (cwd: string, args: string[], input?: unknown) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    input: typeof input === "string" ? input : JSON.stringify(input ?? {}),
  });
  return { status, stdout, stderr };
};
const SILENT = { status: 0, stdout: "", stderr: "" };

const config = { tree: { "src/": { "{Name:pascal}/": { $required: ["index.ts"], "{Name}.tsx": "" } } } };

test("reports results through exit codes", () => {
  const root = createProject({ "treelint.jsonc": config, "src/A/A.tsx": "", "src/A/index.ts": "" });
  expect(run(root, ["check"])).toEqual({ status: 0, stdout: "treelint: OK (3 files checked)\n", stderr: "" });
  addFiles(root, { "src/bad.ts": "" });
  expect(run(root, ["check"]).status).toBe(1);
  expect(run(root, ["check", "--nope"]).status).toBe(2);
  expect(run(root, ["nope"]).status).toBe(2);
  expect(run(root, ["--help"]).stdout).toContain("Usage:");
  expect(run(root, ["tree", "--out"]).stdout).toContain("docs/directory-structure.md");
  expect(run(root, ["--version"]).stdout.trim()).toBe(
    JSON.parse(readFileSync("package.json", "utf8")).version,
  );
  addFiles(root, { "treelint.jsonc": "{" });
  expect(run(root, ["check"]).status).toBe(2);
});

describe("init", () => {
  test("creates a config that passes, the skill and the hooks", () => {
    const root = createProject({
      "src/lib/a.ts": "",
      "src/main.ts": "",
      ".claude/settings.json": {
        model: "x",
        hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] },
      },
    });
    expect(run(root, ["init", "--skill", "--hooks"]).status).toBe(0);
    expect(run(root, ["check"]).status).toBe(0);
    addFiles(root, { "src/new/a.ts": "" });
    expect(run(root, ["check"]).status).toBe(1);
    expect(existsSync(join(root, ".claude/skills/treelint-config/SKILL.md"))).toBe(true);

    const settings = readFileSync(join(root, ".claude/settings.json"), "utf8");
    const { model, hooks } = JSON.parse(settings);
    expect(model).toBe("x");
    expect(hooks.Stop).toHaveLength(2);
    expect(hooks.PostToolUse[0].matcher).toBe("Write|Edit");

    const before = readFileSync(join(root, "treelint.jsonc"), "utf8");
    run(root, ["init", "--hooks"]);
    expect(readFileSync(join(root, "treelint.jsonc"), "utf8")).toBe(before);
    expect(readFileSync(join(root, ".claude/settings.json"), "utf8")).toBe(settings);
  });

  test("works in an empty project and refuses broken settings", () => {
    const root = createProject({});
    expect(run(root, ["init"]).status).toBe(0);
    expect(run(root, ["check"]).status).toBe(0);
    addFiles(root, { ".claude/settings.json": "{ broken" });
    expect(run(root, ["init", "--hooks"]).status).toBe(2);
    expect(readFileSync(join(root, ".claude/settings.json"), "utf8")).toBe("{ broken");
  });
});

describe("post-tool-use hook", () => {
  const event = (root: string, path: string, extra = {}) => ({
    cwd: root,
    tool_name: "Write",
    tool_input: { file_path: join(root, path) },
    tool_response: { type: "create" },
    ...extra,
  });

  test("blocks on a misplaced new file, but not on missing ones", () => {
    const root = createProject({ "treelint.jsonc": config, "src/a.tsx": "", "src/A/A.tsx": "" });
    const { status, stdout, stderr } = run(root, ["hook", "post-tool-use"], event(root, "src/a.tsx"));
    expect({ status, stdout }).toEqual({ status: 2, stdout: "" });
    expect(stderr).toContain("suggest:  src/A/A.tsx");
    expect(run(root, ["hook", "post-tool-use"], event(root, "src/A/A.tsx"))).toEqual(SILENT);
  });

  test("stays silent for existing files, other projects and other tools", () => {
    const root = createProject({ "treelint.jsonc": config, "src/a.tsx": "" });
    const other = createProject({ "x.ts": "" });
    const hook = ["hook", "post-tool-use"];
    expect(run(root, hook, event(root, "src/a.tsx", { tool_response: { type: "update" } }))).toEqual(SILENT);
    expect(run(root, hook, event(root, "src/a.tsx", { tool_name: "Edit" }))).toEqual(SILENT);
    expect(run(root, hook, event(root, "src/gone.tsx"))).toEqual(SILENT);
    expect(run(root, hook, event(other, "x.ts"))).toEqual(SILENT);
    expect(run(root, hook, { cwd: root, tool_name: "Bash", tool_input: { command: "ls" } })).toEqual(SILENT);
  });

  test("reports a config that was just broken", () => {
    const root = createProject({ "treelint.jsonc": '{ "tree": { "src": {} } }' });
    const { status, stderr } = run(
      root,
      ["hook", "post-tool-use"],
      event(root, "treelint.jsonc", { tool_name: "Edit" }),
    );
    expect(status).toBe(2);
    expect(stderr).toContain("treelint.jsonc:1:");
  });
});

describe("stop hook", () => {
  test("sends the agent back once, then only informs the user", () => {
    const root = createProject({ "treelint.jsonc": config, "src/old.ts": "", "other/x": "" });
    commitAll(root);
    expect(run(root, ["hook", "stop"], { cwd: root })).toEqual(SILENT);

    addFiles(root, { "src/A/A.tsx": "" });
    // The current directory of the agent does not limit the check.
    const first = run(root, ["hook", "stop"], { cwd: join(root, "other") });
    expect(first.status).toBe(2);
    expect(first.stderr).toContain("create:   ../src/A/index.ts");
    expect(first.stderr).not.toContain("old.ts");
    // Claude Code does not block when a hook appears to have failed to start.
    expect(first.stderr).not.toMatch(/no such file|can't open/i);

    const second = run(root, ["hook", "stop"], { cwd: root, stop_hook_active: true });
    expect(second.status).toBe(0);
    expect(JSON.parse(second.stdout).systemMessage).toContain("src/A/index.ts");
  });

  test("does nothing in projects without a config", () => {
    const root = createProject({ "a.ts": "" });
    git(root, "init");
    expect(run(root, ["hook", "stop"], { cwd: root })).toEqual(SILENT);
  });

  test("never blocks because of its own failure", () => {
    const root = createProject({});
    expect(run(root, ["hook", "stop"], "not json").status).toBe(1);
    expect(run(root, ["hook", "nope"]).status).toBe(1);
  });
});
