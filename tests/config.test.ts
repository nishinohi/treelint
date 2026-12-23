import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { parse } from "jsonc-parser";
import { expect, test } from "vitest";
import { checkJson, createProject, violationsOf } from "./helpers.ts";

const errorFor = (config: unknown) => {
  try {
    checkJson(createProject({ "treelint.jsonc": config }));
  } catch (error) {
    return (error as Error).message;
  }
  return null;
};

test("accepts comments, trailing commas and a byte order mark", () => {
  expect(errorFor('\uFEFF{\n// comment\n"tree": { "src/": "Code", },\n}')).toBeNull();
});

test("reports the position of syntax errors and duplicate keys", () => {
  expect(errorFor('{\n  "tree": {\n    "src/" "Code"\n  }\n}')).toMatch(/^treelint\.jsonc:3:\d+: /);
  expect(errorFor('{\n  "tree": {\n    "a/": "",\n    "a/": ""\n  }\n}')).toBe(
    'treelint.jsonc:4:5: duplicate key "a/"',
  );
});

test.each([
  [{ trees: {} }, 'unknown property "trees"'],
  [{ tree: { "src/": 1 } }, "must be a description string or an object"],
  [{ tree: { src: {} } }, 'add "/" if it is a directory'],
  [{ tree: { "a/b/": {} } }, "spans several levels"],
  [{ tree: { $requires: [] } }, 'unknown setting "$requires"'],
  [{ tree: { "src/": { $use: "nope" } } }, 'unknown rule "nope"'],
  [{ rules: { a: { $use: "b" }, b: { $use: "a" } }, tree: { "src/": { $use: "a" } } }, "forms a loop"],
  [{ tree: { "{Name}.tsx": "" } }, "no parent directory captures it"],
  [{ extends: "./missing.jsonc" }, "cannot be read"],
  [{ extends: "not-installed/x.jsonc" }, 'cannot resolve "extends"'],
])("rejects %j", (config, message) => {
  expect(errorFor(config)).toContain(message);
});

test("inherits rules, not the tree, and lets local rules win", () => {
  const root = createProject({
    "shared/base.jsonc": { rules: { a: { "a.ts": "" }, b: { "b.ts": "" } }, tree: { $open: false } },
    "treelint.jsonc": {
      extends: "./shared/base.jsonc",
      rules: { b: { "local.ts": "" } },
      tree: { "x/": { $use: "a" }, "y/": { $use: "b" } },
    },
    "x/a.ts": "",
    "y/b.ts": "",
  });
  expect(violationsOf(root)).toEqual(["unexpected y/b.ts"]);
});

test("$use merges settings and entries", () => {
  const root = createProject({
    "treelint.jsonc": {
      rules: { base: { $required: ["a.ts"] } },
      tree: { "x/": { $use: "base", $required: ["b.ts"], "c.ts": "" } },
    },
    "x/c.ts": "",
    "x/d.ts": "",
  });
  expect(violationsOf(root)).toEqual(["unexpected x/d.ts", "missing x/a.ts", "missing x/b.ts"]);
});

test("the JSON schema agrees with the validator", () => {
  const validate = new Ajv({ strict: false }).compile(JSON.parse(readFileSync("schema.json", "utf8")));
  for (const file of [
    "treelint.jsonc",
    ...["atomic-design", "feature-based", "nextjs-app-router", "monorepo", "monorepo/packages/ui"].map(
      (name) => `examples/${name}/treelint.jsonc`,
    ),
  ]) {
    expect(validate(parse(readFileSync(file, "utf8"))), file).toBe(true);
  }
  expect(validate({ tree: { "$postId.tsx": "", "$postId/": {} } })).toBe(true);
  for (const invalid of [
    { trees: {} },
    { tree: { src: {} } },
    { tree: { $requires: [] } },
    { tree: { "a/": 1 } },
  ]) {
    expect(validate(invalid), JSON.stringify(invalid)).toBe(false);
  }
});
