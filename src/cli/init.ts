import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { UsageError } from "../config/errors.ts";
import { CONFIG_NAME } from "../config/raw.ts";
import type { Output } from "./main.ts";

const SKILL = "treelint-config";
const HOOK_EVENTS = [
  { event: "PostToolUse", matcher: "Write|Edit", argument: "post-tool-use" },
  { event: "Stop", matcher: undefined, argument: "stop" },
] as const;

export function runInit(cwd: string, options: { skill: boolean; hooks: boolean }): Output {
  const messages: string[] = [];
  const config = join(cwd, CONFIG_NAME);
  if (existsSync(config)) {
    messages.push(`${CONFIG_NAME} already exists, left unchanged`);
  } else {
    writeFileSync(config, starterConfig(cwd));
    messages.push(`created ${CONFIG_NAME}`);
  }
  if (options.skill) {
    const target = join(cwd, ".claude/skills", SKILL);
    // The built file is dist/cli.js, one level below the package root.
    cpSync(fileURLToPath(new URL(`../skills/${SKILL}`, import.meta.url)), target, { recursive: true });
    messages.push(`installed the skill in .claude/skills/${SKILL}`);
  }
  if (options.hooks) messages.push(addHooks(cwd));
  return { code: 0, stdout: `${messages.map((message) => `treelint: ${message}`).join("\n")}\n` };
}

/** Describes what already exists one level below src/, so that the first check passes. */
function starterConfig(cwd: string): string {
  const children = existsSync(join(cwd, "src"))
    ? readdirSync(join(cwd, "src"), { withFileTypes: true })
        .filter(
          (entry) =>
            entry.name !== ".DS_Store" &&
            entry.name !== "node_modules" &&
            !/[{}*]|^\$[A-Za-z]*$/.test(entry.name),
        )
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .sort()
    : [];
  const src = children.map((name) => `      ${JSON.stringify(name)}: ""`).join(",\n");
  const tree =
    children.length > 0
      ? `    "src/": {\n${src}\n    }`
      : `    // "src/": { "components/": "Shared UI components" }`;
  return `{
  "$schema": "./node_modules/treelint/schema.json",
  // Uses .gitignore syntax. Files ignored by Git are skipped already.
  "ignore": [],
  // Directories with an object value accept only what is listed in it.
  // Directories with a string value accept anything; the string describes them.
  "tree": {
${tree}
  }
}
`;
}

interface HookGroup {
  matcher?: string;
  hooks?: { type?: string; command?: string; args?: string[] }[];
}

function addHooks(cwd: string): string {
  const file = join(cwd, ".claude/settings.json");
  let settings: { hooks?: Record<string, HookGroup[]> } = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw new UsageError(".claude/settings.json is not valid JSON; fix it or add the hooks by hand");
    }
  }
  settings.hooks ??= {};
  let added = 0;
  for (const { event, matcher, argument } of HOOK_EVENTS) {
    settings.hooks[event] ??= [];
    const groups = settings.hooks[event];
    const installed = groups.some((group) =>
      group.hooks?.some((hook) => `${hook.command} ${hook.args?.join(" ")}`.includes("treelint")),
    );
    if (installed) continue;
    groups.push({
      ...(matcher && { matcher }),
      hooks: [
        {
          type: "command",
          // Starting node directly is several times faster than npx or pnpm exec.
          command: "node",
          args: [`\${CLAUDE_PROJECT_DIR}/node_modules/treelint/dist/cli.js`, "hook", argument],
        },
      ],
    });
    added++;
  }
  if (added === 0) return "hooks already exist in .claude/settings.json, left unchanged";
  mkdirSync(join(cwd, ".claude"), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return "added PostToolUse and Stop hooks to .claude/settings.json";
}
