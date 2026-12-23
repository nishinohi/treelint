import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv } from "ajv";
import { parse } from "jsonc-parser";
import { describe, expect, test } from "vitest";
import { readRawConfig } from "../src/config/raw.ts";
import { CASES } from "../src/core/case.ts";
import { matchPattern, parsePattern } from "../src/core/pattern.ts";
import { createProject, violationsOf } from "./helpers.ts";

const DOCUMENT = "docs/configuration.md";

/** Violations of a project that has these files, which are empty. */
const violations = (config: unknown, ...files: string[]) =>
  violationsOf(
    createProject({ "treelint.jsonc": config, ...Object.fromEntries(files.map((file) => [file, ""])) }),
  );

describe("the configuration reference", () => {
  const text = readFileSync(DOCUMENT, "utf8");
  const blocks = [...text.matchAll(/```jsonc\n([\s\S]*?)```/g)].map(([, block = ""]) => block);

  test("has only valid examples", () => {
    const validate = new Ajv({ strict: false }).compile(JSON.parse(readFileSync("schema.json", "utf8")));
    expect(blocks.length).toBeGreaterThan(10);
    for (const block of blocks) {
      expect(validate(parse(block)), block).toBe(true);
      // Rules that come from "extends" are not available here, so only the syntax is checked.
      const root = createProject({ "treelint.jsonc": block });
      expect(() => readRawConfig(join(root, "treelint.jsonc"), "example"), block).not.toThrow();
    }
  });

  test("mentions every property and setting of the schema", () => {
    const { properties, definitions } = JSON.parse(readFileSync("schema.json", "utf8"));
    for (const name of [...Object.keys(properties), ...Object.keys(definitions.directory.properties)]) {
      expect(text).toContain(`\n### \`${name}\`\n`);
    }
  });
});

describe("documented behavior", () => {
  test("the table of cases is correct", () => {
    const rows = [...readFileSync(DOCUMENT, "utf8").matchAll(/^\| `([a-z]+)` +\| (`.*`) +\| (`.*`) +\|$/gm)];
    expect(rows.map(([, name]) => name)).toEqual(CASES.filter((name) => name !== "any"));
    for (const [, name, accepted = "", rejected = ""] of rows) {
      const accepts = (cell: string) =>
        [...cell.matchAll(/`([^`]+)`/g)].map(
          ([, value = ""]) => matchPattern(parsePattern(`{x:${name}}`), value, {}) !== null,
        );
      expect(accepts(accepted), name).not.toContain(false);
      expect(accepts(rejected), name).not.toContain(true);
    }
  });

  test("captures can be combined and converted", () => {
    const tree = {
      "{Name:pascal}/": {
        "{Name|kebab}.css": "",
        "index{,.test}.ts": "",
        "parts/": { "{Name}{Part:pascal}.tsx": "" },
      },
    };
    const files = [
      "user-card.css",
      "index.ts",
      "index.test.ts",
      "parts/UserCardHeader.tsx",
      "parts/Header.tsx",
    ];
    expect(violations({ tree }, ...files.map((file) => `UserCard/${file}`))).toEqual([
      "unexpected UserCard/parts/Header.tsx",
    ]);
  });

  test("a directory without listed entries is open", () => {
    for (const value of ["text", "", {}, { $description: "x" }]) {
      expect(violations({ tree: { "a/": value } }, "a/any/thing.ts")).toEqual([]);
    }
    expect(violations({ tree: { "a/": { $required: ["x.ts"] } } }, "a/y.ts")).toEqual(["missing a/x.ts"]);
    expect(violations({ tree: { "a/": { "x.ts": "" } } }, "a/y.ts")).toEqual(["unexpected a/y.ts"]);
  });

  test("$required is checked only when the directory exists", () => {
    const tree = { "a/": { "b/": { $required: ["x.ts"] } } };
    expect(violations({ tree })).toEqual([]);
    expect(violations({ tree: { ...tree, $required: ["a/"] } })).toEqual(["missing a/"]);
  });

  test("$required accepts patterns", () => {
    const tree = { "a/": { $required: ["{Name:pascal}.tsx"], $open: true } };
    expect(violations({ tree }, "a/x.md")).toEqual(["missing a/{Name:pascal}.tsx"]);
    expect(violations({ tree }, "a/Any.tsx")).toEqual([]);
  });

  test("entries next to $use replace entries of the rule as a whole", () => {
    const rules = { r: { "sub/": { "a.ts": "" }, "b.ts": "" } };
    const tree = { "x/": { $use: "r", "sub/": { "c.ts": "" } } };
    expect(violations({ rules, tree }, "x/sub/a.ts", "x/sub/c.ts", "x/b.ts")).toEqual([
      "unexpected x/sub/a.ts",
    ]);
  });

  test("settings next to $use win, and $required is combined", () => {
    const rules = { r: { $open: false, $required: ["a.ts"] } };
    const tree = { "x/": { $use: "r", $open: true, $required: ["b.ts"] } };
    expect(violations({ rules, tree }, "x/c.ts")).toEqual(["missing x/a.ts", "missing x/b.ts"]);
  });

  test("more specific patterns are matched first, whatever the order", () => {
    const tree = {
      "a/": {
        "*/": { "wild.ts": "" },
        "{n:kebab}/": { "kebab.ts": "" },
        "x-{n:kebab}/": { "prefixed.ts": "" },
        "exact/": { "exact.ts": "" },
      },
    };
    const files = ["a/exact/exact.ts", "a/x-y/prefixed.ts", "a/other/kebab.ts", "a/Wild/wild.ts"];
    expect(violations({ tree }, ...files)).toEqual([]);
  });

  test("* matches nothing, several dots and hidden files", () => {
    expect(violations({ tree: { "a/": { "*.ts": "", "x*": "" } } }, "a/.ts", "a/b.c.ts", "a/x")).toEqual([]);
    expect(violations({ tree: { "a/": { "{x,y}.{ts,tsx}": "" } } }, "a/x.tsx", "a/z.ts")).toEqual([
      "unexpected a/z.ts",
    ]);
  });

  test("a nested capture hides the outer one", () => {
    const tree = { "{n:kebab}/": { "{n:kebab}/": { "{n}.ts": "" } } };
    expect(violations({ tree }, "a/b/b.ts", "a/c/a.ts")).toEqual(["unexpected a/c/a.ts"]);
  });

  test("the config itself is always allowed", () => {
    expect(violations({ tree: { $open: false } })).toEqual([]);
  });

  test("a parent rule stops applying where a nested config takes over", () => {
    const root = createProject({
      "treelint.jsonc": { tree: { "p/": { $config: "allow", $required: ["README.md"], "a.ts": "" } } },
      "p/treelint.jsonc": { tree: { "b/": { "x.ts": "" } } },
      "p/other.ts": "",
    });
    expect(violationsOf(root)).toEqual([]);
  });

  test("later files in extends win over earlier ones", () => {
    const root = createProject({
      "1.jsonc": { rules: { r: { "one.ts": "" } } },
      "2.jsonc": { rules: { r: { "two.ts": "" } } },
      "treelint.jsonc": { extends: ["./1.jsonc", "./2.jsonc"], tree: { "a/": { $use: "r" } } },
      "a/one.ts": "",
      "a/two.ts": "",
    });
    expect(violationsOf(root)).toEqual(["unexpected a/one.ts"]);
  });

  test("ignore patterns are case-sensitive, and the closest config wins", () => {
    const root = createProject({
      "treelint.jsonc": { ignore: ["*.gen.ts", "Skip.ts"] },
      "a/treelint.jsonc": { ignore: ["!keep.gen.ts"], tree: { $open: false } },
      "a/keep.gen.ts": "",
      "a/other.gen.ts": "",
      "a/skip.ts": "",
    });
    expect(violationsOf(root)).toEqual(["unexpected a/keep.gen.ts", "unexpected a/skip.ts"]);
  });

  test("the outermost config up to the repository root is used", () => {
    const root = createProject({
      "treelint.jsonc": { tree: { $open: false } },
      "repo/treelint.jsonc": { tree: {} },
      "repo/a/x.ts": "",
    });
    mkdirSync(join(root, "repo/.git"));
    expect(violationsOf(root, { cwd: join(root, "repo/a") })).toEqual([]);
  });
});
