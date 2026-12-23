import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { runCheck } from "../src/cli/check.ts";
import { runExplain } from "../src/cli/explain.ts";
import { runTree } from "../src/cli/tree.ts";
import { addFiles, commitAll, createProject, git, violationsOf } from "./helpers.ts";

const CLI = resolve("dist/cli.js");
const run = (cwd: string, args: string[], input: unknown = {}) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", input: JSON.stringify(input) });

const closed = { tree: { "src/": { "a.ts": "" } } };

test("a recursive rule used by the root stays closed below it", () => {
  const root = createProject({
    "treelint.jsonc": { rules: { n: { "a.ts": "", "sub/": { $use: "n" } } }, tree: { $use: "n" } },
    "sub/bad.ts": "",
    "sub/sub/bad.ts": "",
    "extra.ts": "",
  });
  expect(violationsOf(root)).toEqual(["unexpected sub/bad.ts", "unexpected sub/sub/bad.ts"]);
});

test("--changed finds missing files in a new directory before and after staging", () => {
  const root = createProject({
    "treelint.jsonc": {
      tree: { "packages/": { "{p:kebab}/": { $required: ["package.json"], $open: true } } },
    },
    "packages/old/src/i.ts": "",
  });
  commitAll(root);
  addFiles(root, { "packages/foo/src/i.ts": "", "packages/old/src/new.ts": "" });
  const expected = ["missing packages/foo/package.json"];
  expect(violationsOf(root, { changed: true })).toEqual(expected);
  git(root, "add", "-A");
  expect(violationsOf(root, { changed: true })).toEqual(expected);
});

test("--changed works when the whole project is in a new directory", () => {
  const root = createProject({ "README.md": "" });
  commitAll(root);
  addFiles(root, { "new/app/treelint.jsonc": closed, "new/app/src/bad.ts": "" });
  expect(violationsOf(root, { cwd: join(root, "new/app"), changed: true })).toEqual([
    "unexpected src/bad.ts",
  ]);
});

test("a negated directory is checked with its content", () => {
  const root = createProject({
    ".gitignore": "generated/\n",
    "treelint.jsonc": {
      ignore: ["!generated/"],
      tree: { "generated/": { "a.ts": "", "s/": { "a.ts": "" } } },
    },
    "generated/bad.ts": "",
    "generated/s/bad.ts": "",
  });
  expect(violationsOf(root)).toEqual(["unexpected generated/bad.ts", "unexpected generated/s/bad.ts"]);
});

test("ignore patterns follow core.ignorecase", () => {
  const root = createProject({ ".gitignore": "build/\n", "treelint.jsonc": closed, "src/Build/x.ts": "" });
  git(root, "init");
  git(root, "config", "core.ignorecase", "false");
  expect(violationsOf(root)).toEqual(["unexpected src/Build/"]);
  git(root, "config", "core.ignorecase", "true");
  expect(violationsOf(root)).toEqual([]);
});

test("reads the ignore files that Git keeps outside the working tree", () => {
  const root = createProject({
    "treelint.jsonc": closed,
    "src/x.local": "",
    "src/x.global": "",
    "src/bad.ts": "",
    "my-excludes": "*.global\n",
  });
  git(root, "init");
  git(root, "config", "core.excludesFile", join(root, "my-excludes"));
  addFiles(root, { ".git/info/exclude": "*.local\n" });
  expect(violationsOf(root)).toEqual(["unexpected src/bad.ts"]);
});

test("ignore files work in a directory that starts with a plus sign", () => {
  const root = createProject({
    "treelint.jsonc": { tree: { "+x/": { ".gitignore": "" } } },
    "+x/.gitignore": "/gen.ts\n",
    "+x/gen.ts": "",
  });
  expect(violationsOf(root)).toEqual([]);
});

test("required files may be ignored, or be the config itself", () => {
  const root = createProject({
    ".gitignore": "gen.ts\n",
    "treelint.jsonc": {
      tree: { $required: ["treelint.jsonc"], "p/": { $required: ["gen.ts"], "a.ts": "" } },
    },
    "p/gen.ts": "",
    "p/a.ts": "",
  });
  expect(violationsOf(root)).toEqual([]);
});

test("one-word constants are converted like longer ones", () => {
  const root = createProject({
    "treelint.jsonc": { tree: { "src/": { "{N:constant}/": { "{N|pascal}.ts": "" } } } },
    "src/MAX/Max.ts": "",
    "src/MAX_SIZE/MaxSize.ts": "",
  });
  expect(violationsOf(root)).toEqual([]);
});

test("accepts absolute paths that go through a link", () => {
  const root = createProject({ "treelint.jsonc": closed, "src/bad.ts": "" });
  const link = join(createProject({}), "link");
  symlinkSync(root, link);
  expect(violationsOf(root, { paths: [join(link, "src/bad.ts")] })).toEqual(["unexpected src/bad.ts"]);
  expect(runExplain(root, join(link, "src/none.ts")).stdout).toContain("src/none.ts: NOT allowed");
});

test("the hint for a cut report repeats the same check", () => {
  const root = createProject({ "treelint.jsonc": closed, "src/x.ts": "", "src/y.ts": "" });
  commitAll(root);
  addFiles(root, { "src/z1.ts": "", "src/z2.ts": "" });
  const options = { json: false, limit: 1 };
  expect(runCheck(root, { ...options, paths: ["src"], changed: true }).stdout).toContain(
    "... and 1 more. Run: npx treelint check src --changed --limit=0",
  );
});

test("tree rejects files and an ambiguous --out", () => {
  const root = createProject({ "treelint.jsonc": closed, "README.md": "", "src/a.ts": "" });
  expect(() => runTree(root, { path: "README.md", out: undefined })).toThrow(
    "npx treelint explain README.md",
  );
  const { status, stderr } = run(root, ["tree", "--out", "s.md"]);
  expect(status).toBe(2);
  expect(stderr).toContain("--out=s.md");
  expect(existsSync(join(root, "docs"))).toBe(false);
  expect(run(root, ["tree", "--out", "src"]).status).toBe(0);
  expect(run(root, ["tree", "src", "--out"]).status).toBe(0);
});

test("init creates a passing config for links, unusual names and nested configs", () => {
  const linked = createProject({ "shared/x.ts": "", "src/a.ts": "" });
  symlinkSync("../shared", join(linked, "src/shared"));
  const unusual = createProject({ "src/a{b}.ts": "", "src/c.ts": "", "src/$id/x.ts": "" });
  const nested = createProject({ "src/treelint.jsonc": { tree: { $open: false } } });
  for (const root of [linked, unusual, nested]) {
    const { stdout } = run(root, ["init"]);
    expect(stdout.includes("src/ is left open")).toBe(root === unusual);
    expect(run(root, ["check"])).toMatchObject({ status: 0, stderr: "" });
  }
  addFiles(nested, { "src/bad.ts": "" });
  expect(violationsOf(nested)).toEqual(["unexpected src/bad.ts"]);
});

test("init keeps an edited skill, and adds hooks next to unrelated ones", () => {
  const root = createProject({
    ".claude/skills/treelint-config/SKILL.md": "edited",
    ".claude/settings.json": {
      hooks: { Stop: [{ hooks: [{ type: "command", command: "/w/treelint/x.sh" }] }] },
    },
  });
  expect(run(root, ["init", "--skill", "--hooks"]).stdout).toContain("PostToolUse and Stop hook");
  expect(readFileSync(join(root, ".claude/skills/treelint-config/SKILL.md"), "utf8")).toBe("edited");
  expect(JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8")).hooks.Stop).toHaveLength(2);
  expect(run(root, ["init", "--hooks"]).stdout).toContain("left unchanged");
});

test("the stop hook also checks the repository around a nested one, but not around a worktree", () => {
  const root = createProject({ "treelint.jsonc": closed, "src/a.ts": "" });
  commitAll(root);
  addFiles(root, { "vendor/sub/x.ts": "" });
  git(join(root, "vendor/sub"), "init");
  git(root, "worktree", "add", "wt");
  addFiles(root, { "src/bad.ts": "" });

  const nested = run(root, ["hook", "stop"], { cwd: join(root, "vendor/sub") });
  expect(nested.status).toBe(2);
  // The commands have to work from where the agent is.
  expect(nested.stderr).toContain(`cd ${root} && npx treelint explain src/bad.ts`);
  expect(run(root, ["hook", "stop"], { cwd: join(root, "wt") })).toMatchObject({ status: 0, stderr: "" });

  addFiles(root, { "wt/src/worse.ts": "" });
  const worktree = run(root, ["hook", "stop"], { cwd: join(root, "wt") }).stderr;
  expect(worktree).toContain("src/worse.ts");
  expect(worktree).not.toContain("src/bad.ts");
});

test("the stop hook falls back to the project of the session", () => {
  const root = createProject({ "treelint.jsonc": closed, "src/bad.ts": "" });
  const elsewhere = createProject({});
  const script = `CLAUDE_PROJECT_DIR='${root}' '${process.execPath}' '${CLI}' hook stop || test $? = 2`;
  const report = execFileSync("sh", ["-c", `{ ${script}; } 2>&1`], {
    cwd: elsewhere,
    encoding: "utf8",
    input: JSON.stringify({ cwd: elsewhere }),
  });
  expect(report).toContain("src/bad.ts");
});
