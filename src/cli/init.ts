import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { UsageError } from "../config/errors.ts";
import { CONFIG_NAME, isSetting } from "../config/raw.ts";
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
    const { text, skipped } = starterConfig(cwd);
    writeFileSync(config, text);
    messages.push(`created ${CONFIG_NAME}`);
    if (skipped.length > 0) {
      messages.push(
        `src/ is left open, because these names cannot be written exactly: ${skipped.join(", ")}`,
      );
    }
  }
  if (options.skill) {
    const target = join(cwd, ".claude/skills", SKILL);
    if (existsSync(target)) {
      messages.push(`.claude/skills/${SKILL} already exists, left unchanged; delete it first to update it`);
    } else {
      // The built file is dist/cli.js, one level below the package root.
      cpSync(fileURLToPath(new URL(`../skills/${SKILL}`, import.meta.url)), target, { recursive: true });
      messages.push(`installed the skill in .claude/skills/${SKILL}`);
    }
  }
  if (options.hooks) messages.push(addHooks(cwd));
  return { code: 0, stdout: `${messages.map((message) => `treelint: ${message}`).join("\n")}\n` };
}

/** Describes what already exists one level below src/, so that the first check passes. */
function starterConfig(cwd: string): { text: string; skipped: string[] } {
  const directory = join(cwd, "src");
  const names = existsSync(directory)
    ? readdirSync(directory).filter((name) => name !== ".DS_Store" && name !== "node_modules")
    : [];
  const isDirectory = (name: string) =>
    statSync(join(directory, name), { throwIfNoEntry: false })?.isDirectory() === true;
  // Braces and asterisks have a meaning in patterns, and there is no way to escape them.
  const skipped = names.filter((name) => /[{}*]/.test(name) || (isSetting(name) && !isDirectory(name)));
  const entries = names
    .filter((name) => !skipped.includes(name))
    .map((name) => `${JSON.stringify(isDirectory(name) ? `${name}/` : name)}: ""`)
    .toSorted();
  if (skipped.length > 0) entries.unshift(`"$open": true`);

  let tree = `    // "src/": { "components/": "Shared UI components" }`;
  if (names.includes(CONFIG_NAME)) tree = `    "src/": { "$config": "allow" }`;
  else if (entries.length > 0) tree = `    "src/": {\n      ${entries.join(",\n      ")}\n    }`;
  return { text: renderStarter(tree), skipped: names.includes(CONFIG_NAME) ? [] : skipped };
}

const renderStarter = (tree: string) => `{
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
  const added: string[] = [];
  for (const { event, matcher, argument } of HOOK_EVENTS) {
    settings.hooks[event] ??= [];
    const groups = settings.hooks[event];
    const installed = groups.some((group) =>
      group.hooks?.some((hook) => isTreelintHook([hook.command, ...(hook.args ?? [])].join(" "), argument)),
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
    added.push(event);
  }
  if (added.length === 0) return "hooks already exist in .claude/settings.json, left unchanged";
  mkdirSync(join(cwd, ".claude"), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return `added to .claude/settings.json: ${added.join(" and ")} hook`;
}

/** Matches any way to start it, e.g. "npx treelint hook stop", but not other scripts. */
const isTreelintHook = (command: string, argument: string) =>
  command.includes("treelint") && new RegExp(`\\shook ${argument}\\b`).test(command);
