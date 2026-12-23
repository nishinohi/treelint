import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { runExplain } from "../src/cli/explain.ts";
import { runTree } from "../src/cli/tree.ts";
import { check, resolvePath } from "../src/core/check.ts";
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

describe("examples", () => {
  const load = (name: string) => {
    const root = createProject({});
    cpSync(join("examples", name), root, { recursive: true });
    return findProject(root);
  };

  test.each([
    [
      "atomic-design",
      ["src/components/atoms/Button/Button.stories.tsx", "src/App.tsx"],
      ["src/components/Button.tsx", "src/components/atoms/Button/Card.tsx"],
    ],
    [
      "feature-based",
      [
        "src/features/user-profile/hooks/useUser.ts",
        "src/features/cart/index.ts",
        "src/shared/utils/format-date.ts",
      ],
      ["src/features/Cart/index.ts", "src/features/cart/hooks/cart.ts", "src/utils/a.ts"],
    ],
    [
      "nextjs-app-router",
      [
        "src/app/(shop)/[slug]/page.tsx",
        "src/app/not-found.tsx",
        "src/app/blog/_components/Post.tsx",
        "src/app/globals.css",
      ],
      ["src/app/blog/Post.tsx", "src/app/blog/globals.css"],
    ],
    [
      "monorepo",
      ["packages/core/src/a.ts", "packages/ui/src/Button/Button.tsx", "packages/ui/package.json"],
      ["packages/ui/src/button.tsx", "packages/core/lib/a.ts", "packages/Core/src/a.ts"],
    ],
  ])("%s", (name, valid, invalid) => {
    const project = load(name);
    for (const path of valid) expect(resolvePath(project, path, "file").status, path).toMatch(/allowed|open/);
    for (const path of invalid) expect(resolvePath(project, path, "file").status, path).toBe("unexpected");
    check(project); // loads every nested config
  });

  test("are shown in the README exactly as tested", () => {
    const readme = readFileSync("README.md", "utf8");
    for (const name of [
      "atomic-design",
      "feature-based",
      "nextjs-app-router",
      "monorepo",
      "monorepo/packages/ui",
    ]) {
      expect(readme, name).toContain(readFileSync(`examples/${name}/treelint.jsonc`, "utf8"));
    }
  });
});
