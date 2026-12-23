import { join } from "node:path";
import { expect, test } from "vitest";
import { runCheck } from "../src/cli/check.ts";
import { isTypo } from "../src/core/case.ts";
import { checkJson, createProject } from "./helpers.ts";

const suggestions = (tree: unknown, ...files: string[]) => {
  const root = createProject({
    "treelint.jsonc": { tree },
    ...Object.fromEntries(files.map((file) => [file, ""])),
  });
  return Object.fromEntries(checkJson(root).violations.map((v) => [v.path, v.suggestions]));
};

const monorepo = {
  "apps/": { "web/": { "components/": { "{name:kebab}.tsx": "" }, "hooks/": { "use-{name:kebab}.ts": "" } } },
  "packages/": { "{p:kebab}/": { "package.json": "", "src/": { $open: true, $required: ["index.ts"] } } },
};

test("prefers an open directory next to the file over a match in another app", () => {
  expect(suggestions(monorepo, "packages/ui/dialog.tsx", "packages/ui/src/index.ts")).toEqual({
    "packages/ui/dialog.tsx": ["packages/ui/src/dialog.tsx"],
  });
});

test("does not guess between several open directories", () => {
  const tree = { ...monorepo, "packages/": { "{p:kebab}/": { "src/": "", "test/": "" } } };
  expect(suggestions(tree, "packages/ui/dialog.tsx")).toEqual({ "packages/ui/dialog.tsx": [] });
});

test("looks in other top-level directories only for distinctive names", () => {
  const tree = { ...monorepo, "packages/": { "{p:kebab}/": { "package.json": "" } } };
  expect(suggestions(tree, "packages/ui/dialog.tsx", "packages/ui/use-dialog.ts")).toEqual({
    "packages/ui/dialog.tsx": [],
    "packages/ui/use-dialog.ts": ["apps/web/hooks/use-dialog.ts"],
  });
});

test("lists the closest location first", () => {
  const files = { "{name:kebab}.ts": "" };
  const tree = { "src/": { "a/": files, "b/": { "c/": { "x.md": "" }, "d/": files } } };
  expect(suggestions(tree, "src/b/c/util.ts")).toEqual({
    "src/b/c/util.ts": ["src/b/d/util.ts", "src/a/util.ts"],
  });
});

test("restores missing separators without splitting words", () => {
  const tree = { "hooks/": { "use-{name:kebab}.ts": "" } };
  expect(suggestions(tree, "hooks/useToggle.ts", "hooks/user.ts")).toEqual({
    "hooks/useToggle.ts": ["hooks/use-toggle.ts"],
    "hooks/user.ts": [],
  });
});

test("corrects small typos in exact names", () => {
  const tree = {
    "ui/": { "style.css": "", "api.ts": "", "index.ts": "" },
    "x/": { "components/": { "a.ts": "" } },
  };
  expect(suggestions(tree, "ui/styles.css", "ui/app.ts", "ui/index.tsx", "x/component/b.md")).toEqual({
    "ui/styles.css": ["ui/style.css"],
    "ui/app.ts": [],
    "ui/index.tsx": [],
    "x/component/": ["x/components/"],
  });
  expect([isTypo("style", "styles"), isTypo("stile", "style"), isTypo("hook", "books")]).toEqual([
    true,
    true,
    false,
  ]);
});

test("prints paths from the project root when some are outside the current directory", () => {
  const root = createProject({
    "treelint.jsonc": { tree: { "src/": { "a/": { "b/": { "x.ts": "" } } } } },
    "src/bad.ts": "",
    "src/a/b/bad.ts": "",
  });
  const options = { json: false, changed: false, limit: 1 };
  const outside = runCheck(join(root, "src/a/b"), { ...options, paths: ["../.."] }).stdout;
  expect(outside).toContain(`violations (paths are relative to ${root})\n\nsrc/a/b/bad.ts\n`);
  expect(outside).toContain(`Run: cd ${root} && npx treelint check src --limit=0`);
  expect(outside).not.toContain("../");

  const inside = runCheck(join(root, "src/a/b"), { ...options, paths: ["."] }).stdout;
  expect(inside).toContain("violation\n\nbad.ts\n");
});

test("explains how to require something in a subdirectory", () => {
  const root = createProject({ "treelint.jsonc": { tree: { $required: ["src/index.ts"] } } });
  expect(() => checkJson(root)).toThrow('put "$required" inside "src/" instead');
});
