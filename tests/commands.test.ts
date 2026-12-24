import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { runExplain } from "../src/cli/explain.ts";
import { runTree } from "../src/cli/tree.ts";
import { resolvePath, suggestionsFor } from "../src/core/check.ts";
import { findProject } from "../src/core/project.ts";
import { createProject } from "./helpers.ts";

const config = {
  rules: {
    component: {
      $required: ["{Name}.tsx"],
      "{Name}.tsx": "Component",
      "parts/": { "{Name:pascal}/": { $use: "component" } },
    },
  },
  tree: {
    "src/": {
      "ui/": { $description: "Shared UI", "{Name:pascal}/": { $use: "component" } },
      "lib/": "Helpers",
    },
  },
};

describe("tree", () => {
  test("draws the expected structure and stops at recursion", () => {
    const root = createProject({ "treelint.jsonc": config });
    expect(runTree(root, { path: undefined, out: undefined }).stdout).toBe(
      `./                                  # other content is allowed
└── src/
    ├── ui/                         # Shared UI
    │   └── {Name:pascal}/
    │       ├── {Name}.tsx          # required; Component
    │       └── parts/
    │           └── {Name:pascal}/  # same content as the parent "component"
    └── lib/                        # Helpers
`,
    );
  });

  test("fills in known names for a path that need not exist", () => {
    const root = createProject({ "treelint.jsonc": config });
    const { stdout } = runTree(root, { path: "src/ui/Card", out: undefined });
    expect(stdout).toMatch(/^src\/ui\/Card\/\n├── Card\.tsx +# required; Component\n└── parts\/\n/);
    expect(() => runTree(root, { path: "src/nope", out: undefined })).toThrow("not part of the structure");
  });

  test("writes Markdown to docs/ by default, or plain text to another file", () => {
    const root = createProject({ "treelint.jsonc": config, "a/treelint.jsonc": { tree: { "x.ts": "X" } } });
    expect(runTree(join(root, "a"), { path: undefined, out: "" }).stdout).toContain(
      "../docs/directory-structure.md",
    );
    const markdown = readFileSync(join(root, "docs/directory-structure.md"), "utf8");
    expect(markdown).toContain("# Directory structure\n\n```text\n./");
    expect(markdown).toContain("```text\na/");
    runTree(root, { path: "src", out: "out/tree.txt" });
    expect(readFileSync(join(root, "out/tree.txt"), "utf8")).toMatch(/^src\/\n/);
  });
});

test("explain covers every outcome", () => {
  const root = createProject({ "treelint.jsonc": { ...config, ignore: ["*.snap"] } });
  const explain = (path: string) => runExplain(root, path).stdout;
  expect(explain("src/ui/Card/Card.tsx")).toContain(
    "src/ui/Card/Card.tsx: allowed - Component\nconfig: treelint.jsonc",
  );
  expect(explain("src/ui/Card/")).toContain("├── Card.tsx");
  expect(explain("src/x.snap")).toContain("ignored");
  expect(explain("src/lib/a.ts")).toContain("allowed (no rule defines the content of src/lib/)");
  expect(explain("README.md")).toContain("allowed (no rule defines the content of ./)");
  const wrong = explain("src/ui/card.tsx");
  expect(wrong).toContain("NOT allowed");
  expect(wrong).toContain("Valid locations:\n  src/ui/Card/Card.tsx\n");
});

describe("the examples guide", () => {
  const guide = readFileSync("docs/examples.md", "utf8");
  const load = (name: string) => {
    const root = createProject({});
    cpSync(join("examples", name), root, { recursive: true });
    return root;
  };

  test.each([
    ["Atomic Design", "atomic-design", [""]],
    ["Feature-based", "feature-based", [""]],
    ["Next.js App Router", "nextjs-app-router", [""]],
    ["Monorepo", "monorepo", ["", "packages/ui"]],
  ])("%s is up to date", (title, name, configs) => {
    const section = guide.split("\n## ").find((text) => text.startsWith(`${title}\n`)) ?? "";
    for (const directory of configs) {
      expect(section).toContain(readFileSync(join("examples", name, directory, "treelint.jsonc"), "utf8"));
    }
    const root = load(name);
    expect(section).toContain(
      `\`\`\`text\n${runTree(root, { path: undefined, out: undefined }).stdout}\`\`\``,
    );

    const project = findProject(root);
    const rows = [...section.matchAll(/^\| `(.+?)` +\| (Allowed|Not allowed) +\| (.*?) *\|$/gm)];
    expect(rows.length).toBeGreaterThan(5);
    for (const [, path = "", result, suggested = ""] of rows) {
      const resolved = resolvePath(project, path, "file");
      expect(resolved.status === "unexpected", path).toBe(result === "Not allowed");
      const { scope, kind } = resolved;
      const violation = {
        type: "unexpected",
        kind,
        path: resolved.path,
        directory: scope.directory,
        scope,
      } as const;
      const suggestions = resolved.status === "unexpected" ? suggestionsFor(violation) : [];
      expect(suggested, path).toBe(suggestions.map((item) => `\`${item}\``).join(", "));
    }
  });

  test("the README shows the first example as it is", () => {
    const example = readFileSync("examples/atomic-design/treelint.jsonc", "utf8");
    expect(readFileSync("README.md", "utf8")).toContain(example);
  });
});

test("the Japanese README has the same structure and code as the English one", () => {
  const outline = (file: string) => {
    const text = readFileSync(file, "utf8");
    const code = text.match(/^```\w+\n[\s\S]*?^```$/gm) ?? [];
    const prose = text.replace(/^```\w+\n[\s\S]*?^```$/gm, "");
    const count = (pattern: RegExp) => prose.match(pattern)?.length ?? 0;
    return { code, headings: prose.match(/^#+(?= )/gm), items: count(/^- /gm), rows: count(/^\|/gm) };
  };
  expect(outline("README.ja.md")).toEqual(outline("README.md"));
  expect(outline("README.md").code.length).toBeGreaterThan(5);
});
