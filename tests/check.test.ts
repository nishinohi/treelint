import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { runCheck } from "../src/cli/check.ts";
import { addFiles, checkJson, commitAll, createProject, git, violationsOf } from "./helpers.ts";

const component = {
  $required: ["{Name}.tsx", "index.ts"],
  "{Name}.tsx": "",
  "{Name}.test.tsx": "",
  "index.ts": "",
};
const config = {
  rules: { component },
  tree: {
    "src/": {
      "components/": { "{Name:pascal}/": { $use: "component" } },
      "hooks/": { "use{Name:pascal}.ts": "" },
      "lib/": "Anything",
    },
  },
};
const button = { "src/components/Button/Button.tsx": "", "src/components/Button/index.ts": "" };

test("accepts a valid project, and ignores what the config does not describe", () => {
  const root = createProject({
    "treelint.jsonc": config,
    ...button,
    "src/lib/a/B_c.js": "",
    "README.md": "",
    "etc/x": "",
  });
  expect(violationsOf(root)).toEqual([]);
});

test("reports misplaced, misnamed and missing entries with suggestions", () => {
  const root = createProject({
    "treelint.jsonc": config,
    "src/components/button.tsx": "",
    "src/components/Card/card.test.tsx": "",
    "src/components/Card/useCard.ts": "",
    "src/other/deep/file.ts": "",
  });
  const { violations } = checkJson(root);
  expect(violations.map((v) => [v.type, v.path, v.suggestions])).toEqual([
    ["unexpected", "src/components/Card/card.test.tsx", ["src/components/Card/Card.test.tsx"]],
    ["unexpected", "src/components/Card/useCard.ts", ["src/hooks/useCard.ts"]],
    ["missing", "src/components/Card/Card.tsx", []],
    ["missing", "src/components/Card/index.ts", []],
    ["unexpected", "src/components/button.tsx", ["src/components/Button/Button.tsx"]],
    ["unexpected", "src/other/", []],
  ]);
  expect(violations[0]?.expected).toEqual(["Card.tsx", "Card.test.tsx", "index.ts"]);
});

test("$open overrides the default in both directions", () => {
  const root = createProject({
    "treelint.jsonc": { tree: { $open: false, "a/": { $open: true, "x.ts": "" }, "b/": { $open: false } } },
    "a/other.ts": "",
    "b/file.ts": "",
    "extra.md": "",
  });
  expect(violationsOf(root)).toEqual(["unexpected b/file.ts", "unexpected extra.md"]);
});

test("rules can be recursive", () => {
  const root = createProject({
    "treelint.jsonc": {
      rules: { node: { "{n:kebab}.ts": "", "sub/": { $use: "node" } } },
      tree: { "src/": { $use: "node" } },
    },
    "src/sub/sub/ok.ts": "",
    "src/sub/sub/Bad.ts": "",
  });
  expect(violationsOf(root)).toEqual(["unexpected src/sub/sub/Bad.ts"]);
});

describe("ignore", () => {
  test("combines the config with nested .gitignore files", () => {
    const root = createProject({
      "treelint.jsonc": {
        ignore: ["*.snap", "!keep.log"],
        tree: { "src/": { "a.ts": "", "sub/": { "a.ts": "" } } },
      },
      ".gitignore": "*.log\n/src/gen/\n",
      "src/.gitignore": "tmp\n",
      "src/x.snap": "",
      "src/x.log": "",
      "src/keep.log": "",
      "src/gen/x": "",
      "src/sub/tmp/x": "",
      "src/node_modules/x/y": "",
      "src/bad.ts": "",
    });
    expect(violationsOf(root)).toEqual([
      "unexpected src/.gitignore",
      "unexpected src/bad.ts",
      "unexpected src/keep.log",
    ]);
  });

  test("applies .gitignore files above the config", () => {
    const root = createProject({
      ".gitignore": "/app/src/gen\n",
      "app/treelint.jsonc": { tree: { "src/": { "a.ts": "" } } },
      "app/src/gen/x": "",
      "app/src/b.ts": "",
    });
    git(root, "init");
    expect(violationsOf(root, { cwd: join(root, "app") })).toEqual(["unexpected src/b.ts"]);
  });

  test("does not report directories that only contain ignored files", () => {
    const root = createProject({
      "treelint.jsonc": { tree: { "packages/": { "new/": { $required: ["package.json"] } } } },
      "packages/old/node_modules/x": "",
      "packages/new/node_modules/x": "",
    });
    expect(violationsOf(root)).toEqual([]);
  });
});

test("checks symbolic links by name without following them", () => {
  const root = createProject({ "treelint.jsonc": config, "src/lib/a.ts": "" });
  mkdirSync(join(root, "src/components"));
  symlinkSync(root, join(root, "src/lib/loop"));
  symlinkSync(join(root, "src/lib"), join(root, "src/components/Linked"));
  symlinkSync("nowhere", join(root, "src/components/broken"));
  expect(violationsOf(root)).toEqual(["unexpected src/components/broken"]);
});

describe("paths", () => {
  test("limits the check to the given paths", () => {
    const root = createProject({
      "treelint.jsonc": config,
      "src/components/a.tsx": "",
      "src/hooks/b.ts": "",
      "src/x/y/z.ts": "",
    });
    expect(violationsOf(root, { paths: ["src/hooks"] })).toEqual(["unexpected src/hooks/b.ts"]);
    expect(violationsOf(root, { cwd: join(root, "src"), paths: ["components/a.tsx"] })).toEqual([
      "unexpected src/components/a.tsx",
    ]);
    expect(violationsOf(root, { paths: ["src/x/y/z.ts", "src/x/y"] })).toEqual(["unexpected src/x/"]);
    expect(() => violationsOf(root, { paths: ["nope"] })).toThrow("does not exist");
    expect(() => violationsOf(root, { paths: [".."] })).toThrow("outside the project root");
  });
});

describe("nested configs", () => {
  const strict = { tree: { $open: false, "own.ts": "" } };

  test("take over where the parent allows it or defines nothing", () => {
    const root = createProject({
      "treelint.jsonc": {
        tree: { "packages/": { "{p:kebab}/": { $config: "allow", "default.ts": "" }, "free/": "Anything" } },
      },
      "packages/a/default.ts": "",
      "packages/a/own.ts": "",
      "packages/b/treelint.jsonc": strict,
      "packages/b/own.ts": "",
      "packages/b/default.ts": "",
      "packages/free/deep/treelint.jsonc": strict,
      "packages/free/deep/x.ts": "",
      "tools/treelint.jsonc": strict,
      "tools/x.ts": "",
    });
    expect(violationsOf(root)).toEqual([
      "unexpected packages/a/own.ts",
      "unexpected packages/b/default.ts",
      "unexpected packages/free/deep/x.ts",
      "unexpected tools/x.ts",
    ]);
    // The same rules apply when started inside a package.
    expect(violationsOf(root, { cwd: join(root, "packages/b"), paths: ["."] })).toEqual([
      "unexpected packages/b/default.ts",
    ]);
    expect(checkJson(root).violations[1]?.config).toBe("packages/b/treelint.jsonc");
  });

  test("cannot be used to escape from the parent", () => {
    const root = createProject({
      "treelint.jsonc": config,
      ...button,
      "src/components/Button/treelint.jsonc": { tree: {} },
      "src/components/Button/extra.ts": "",
    });
    const expected = ["config-not-allowed src/components/Button/treelint.jsonc"];
    expect(violationsOf(root)).toEqual([...expected, "unexpected src/components/Button/extra.ts"]);
    expect(violationsOf(root, { paths: ["src/components/Button/treelint.jsonc"] })).toEqual(expected);
  });

  test("can be required", () => {
    const root = createProject({
      "treelint.jsonc": { tree: { "apps/": { "{app:kebab}/": { $config: "required" } } } },
      "apps/web/x.ts": "",
    });
    expect(violationsOf(root)).toEqual(["config-missing apps/web/treelint.jsonc"]);
  });

  test("work without a config at the repository root", () => {
    const root = createProject({ "a/treelint.jsonc": strict, "a/x.ts": "", "b/x.ts": "" });
    git(root, "init");
    expect(violationsOf(root)).toEqual(["unexpected a/x.ts"]);
  });

  test("inherit the ignore list", () => {
    const root = createProject({
      "treelint.jsonc": { ignore: ["*.gen.ts"] },
      "a/treelint.jsonc": { ...strict, ignore: ["/skip.ts"] },
      "a/x.gen.ts": "",
      "a/skip.ts": "",
      "a/sub/skip.ts": "",
    });
    expect(violationsOf(root)).toEqual(["unexpected a/sub/"]);
  });
});

test("fails when there is no config at all", () => {
  expect(() => violationsOf(createProject({ "a.ts": "" }))).toThrow("no treelint.jsonc found");
});

describe("--changed", () => {
  test("keeps only problems caused by uncommitted changes", () => {
    const root = createProject({
      "treelint.jsonc": config,
      ...button,
      "src/components/Old/Old.tsx": "",
      "src/hooks/legacy.ts": "",
      "src/legacy/a.ts": "",
    });
    commitAll(root);
    expect(violationsOf(root)).toHaveLength(3);
    expect(violationsOf(root, { changed: true })).toEqual([]);

    // Editing old files is not a structural change.
    addFiles(root, { "src/hooks/legacy.ts": "edited", "src/components/Old/Old.tsx": "edited" });
    expect(violationsOf(root, { changed: true })).toEqual([]);

    addFiles(root, {
      "src/hooks/new.ts": "",
      "src/components/Card/Card.tsx": "",
      "src/legacy/b.ts": "",
      "src/empty/": "",
    });
    git(root, "mv", "src/components/Button/index.ts", "src/components/Button/Button.test.tsx");
    expect(violationsOf(root, { changed: true })).toEqual([
      "missing src/components/Button/index.ts",
      "missing src/components/Card/index.ts",
      "unexpected src/empty/",
      "unexpected src/hooks/new.ts",
      "unexpected src/legacy/",
    ]);
  });

  test("notices deleted files", () => {
    const root = createProject({ "treelint.jsonc": config, ...button });
    commitAll(root);
    rmSync(join(root, "src/components/Button/index.ts"));
    expect(violationsOf(root, { changed: true })).toEqual(["missing src/components/Button/index.ts"]);
  });

  test("handles a project below the repository root and unusual names", () => {
    const root = createProject({ "app/treelint.jsonc": config, "README.md": "" });
    commitAll(root);
    addFiles(root, { "app/src/hooks/日本 語.ts": "", "src/hooks/outside.ts": "" });
    expect(violationsOf(root, { cwd: join(root, "app"), changed: true })).toEqual([
      "unexpected src/hooks/日本 語.ts",
    ]);
  });
});

test("the text report is compact and actionable", () => {
  const root = createProject({
    "treelint.jsonc": config,
    "pnpm-lock.yaml": "",
    "src/components/button.tsx": "",
    "src/(x)/a.ts": "",
  });
  const { stdout, code } = runCheck(join(root, "src"), {
    paths: ["components"],
    changed: false,
    json: false,
    limit: 50,
  });
  expect(code).toBe(1);
  expect(stdout).toBe(`treelint: 1 directory structure violation

components/button.tsx
  suggest:  components/Button/Button.tsx
  problem:  this file is not allowed in components/
  expected: {Name:pascal}/

Next:
- Rules for one path: pnpm exec treelint explain components/button.tsx
- Expected structure: pnpm exec treelint tree components/
- Fix the files: move or rename them and update imports, or add what is missing.
- Do not edit ../treelint.jsonc or add ignores just to pass. If the structure itself should change, ask the user.
`);
  const limited = runCheck(root, { paths: [], changed: false, json: false, limit: 1 }).stdout;
  expect(limited).toContain("... and 1 more.");
  expect(limited).toContain("explain 'src/(x)/'");
});
