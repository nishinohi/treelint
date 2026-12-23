import { readFileSync } from "node:fs";
import {
  findNodeAtLocation,
  getNodeValue,
  type JSONPath,
  type Node,
  type ParseError,
  parseTree,
  printParseErrorCode,
} from "jsonc-parser";
import { PatternError, parsePattern } from "../core/pattern.ts";
import { ConfigError } from "./errors.ts";

export const CONFIG_NAME = "treelint.jsonc";

/** Settings are plain words, so route files such as `$postId.tsx` or `$postId/` stay usable as names. */
export const isSetting = (key: string) => /^\$[A-Za-z]*$/.test(key);

export type RawDirectory = { [key: string]: unknown };

export interface RawConfig {
  extends?: string | string[];
  ignore?: string[];
  rules?: Record<string, RawDirectory>;
  tree?: RawDirectory;
}

/** Parses and validates one file. `display` is the path used in messages. */
export function readRawConfig(file: string, display: string): RawConfig {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new ConfigError(`${display}: cannot be read (${(error as NodeJS.ErrnoException).code})`);
  }
  text = text.replace(/^\uFEFF/, "");

  const position = (offset: number) => {
    const before = text.slice(0, offset).split("\n");
    return `${display}:${before.length}:${(before.at(-1)?.length ?? 0) + 1}`;
  };

  const parseErrors: ParseError[] = [];
  const root = parseTree(text, parseErrors, { allowTrailingComma: true });
  const first = parseErrors[0];
  if (first) throw new ConfigError(`${position(first.offset)}: ${printParseErrorCode(first.error)}`);
  if (root?.type !== "object") throw new ConfigError(`${display}: must contain a JSON object`);

  const problems: string[] = [];
  const report = (path: JSONPath, message: string) => {
    const node = findNodeAtLocation(root, path);
    problems.push(`${position((node?.parent ?? node ?? root).offset)}: ${message}`);
  };

  reportDuplicateKeys(root, (node, key) => problems.push(`${position(node.offset)}: duplicate key "${key}"`));

  const value = getNodeValue(root) as Record<string, unknown>;
  for (const key of Object.keys(value)) {
    if (!["$schema", "extends", "ignore", "rules", "tree"].includes(key)) {
      report([key], `unknown property "${key}"; use extends, ignore, rules or tree`);
    }
  }
  if (value.extends !== undefined && typeof value.extends !== "string" && !isStringArray(value.extends)) {
    report(["extends"], `"extends" must be a string or an array of strings`);
  }
  if (value.ignore !== undefined && !isStringArray(value.ignore)) {
    report(["ignore"], `"ignore" must be an array of strings`);
  }
  if (value.rules !== undefined) {
    if (isObject(value.rules)) {
      for (const [name, rule] of Object.entries(value.rules)) {
        if (isObject(rule)) validateDirectory(rule, ["rules", name], report);
        else report(["rules", name], `rule "${name}" must be an object`);
      }
    } else {
      report(["rules"], `"rules" must be an object`);
    }
  }
  if (value.tree !== undefined) {
    if (isObject(value.tree)) validateDirectory(value.tree, ["tree"], report);
    else report(["tree"], `"tree" must be an object`);
  }

  if (problems.length > 0) throw new ConfigError(problems.join("\n"));
  return value as RawConfig;
}

function reportDuplicateKeys(node: Node, report: (node: Node, key: string) => void): void {
  if (node.type === "object") {
    const seen = new Set<string>();
    for (const property of node.children ?? []) {
      const key = property.children?.[0]?.value as string;
      if (seen.has(key)) report(property, key);
      seen.add(key);
    }
  }
  for (const child of node.children ?? []) reportDuplicateKeys(child, report);
}

function validateDirectory(
  directory: RawDirectory,
  path: JSONPath,
  report: (path: JSONPath, message: string) => void,
): void {
  for (const [key, value] of Object.entries(directory)) {
    const here = [...path, key];
    if (isSetting(key)) {
      const expected = settingProblem(key, value);
      if (expected) report(here, expected);
      if (key === "$required" && isStringArray(value)) {
        for (const item of value) {
          if (/\/./.test(item)) {
            const [first] = item.split("/");
            report(
              here,
              `"${item}" in "$required" spans several levels; put "$required" inside "${first}/" instead`,
            );
          } else checkPattern(item, here, report);
        }
      }
      continue;
    }
    if (!checkPattern(key, here, report)) continue;
    if (typeof value === "string") continue;
    if (!key.endsWith("/")) {
      report(
        here,
        `"${key}" is a file, so its value must be a description string; add "/" if it is a directory`,
      );
    } else if (isObject(value)) {
      validateDirectory(value, here, report);
    } else {
      report(here, `"${key}" must be a description string or an object`);
    }
  }
}

function checkPattern(
  key: string,
  path: JSONPath,
  report: (path: JSONPath, message: string) => void,
): boolean {
  try {
    parsePattern(key);
    return true;
  } catch (error) {
    if (!(error instanceof PatternError)) throw error;
    report(path, error.message);
    return false;
  }
}

function settingProblem(key: string, value: unknown): string | null {
  switch (key) {
    case "$description":
    case "$use":
      return typeof value === "string" ? null : `"${key}" must be a string`;
    case "$open":
      return typeof value === "boolean" ? null : `"$open" must be true or false`;
    case "$required":
      return isStringArray(value) ? null : `"$required" must be an array of strings`;
    case "$config":
      return value === "allow" || value === "required" ? null : `"$config" must be "allow" or "required"`;
    default:
      return `unknown setting "${key}"; use $description, $use, $required, $open or $config`;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
