import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { displayPath, fittingPaths, resolvePath, suggestionsFor, type Violation } from "../core/check.ts";
import { asDirectory } from "../core/paths.ts";
import type { Kind } from "../core/pattern.ts";
import { findProject } from "../core/project.ts";
import { renderTree } from "../reporters/tree.ts";
import { locate, noConfig } from "./check.ts";
import type { Output } from "./main.ts";

/** Paths are relative to the project root here, because the rules are. */
export function runExplain(cwd: string, input: string): Output {
  const project = findProject(cwd);
  const absolute = resolve(cwd, input);
  const isDirectory = /[\\/]$/.test(input) || (existsSync(absolute) && statSync(absolute).isDirectory());
  const kind: Kind = isDirectory ? "directory" : "file";
  const path = locate(project, absolute);
  const result = resolvePath(project, path, kind);
  if (project.configs.size === 0) throw noConfig(project);

  const { scope } = result;
  const shown = displayPath(path, kind);
  const parentName = asDirectory(scope.directory);
  const lines: string[] = [];

  switch (result.status) {
    case "ignored":
      lines.push(`${shown}: ignored (${displayPath(result.path, result.kind)} matches an ignore pattern)`);
      return { code: 0, stdout: `${lines.join("\n")}\n` };
    case "open":
      lines.push(`${shown}: allowed (no rule defines the content of ${parentName})`);
      break;
    case "allowed":
      lines.push(`${shown}: allowed${result.description ? ` - ${result.description}` : ""}`);
      break;
    case "unexpected":
      lines.push(`${shown}: NOT allowed`);
      lines.push(`reason: ${displayPath(result.path, result.kind)} is not defined in ${parentName}`);
  }
  if (result.configProblem) {
    lines.push(
      "problem: a nested treelint.jsonc is not allowed here; the parent config defines this directory",
    );
  }
  const config = (result.inside ?? scope).config;
  if (config) lines.push(`config: ${config.display}`);

  if (result.status === "unexpected") {
    const violation: Violation = {
      type: "unexpected",
      kind: result.kind,
      path: result.path,
      directory: scope.directory,
      scope,
    };
    // When a parent directory is the problem, also look for a home for the entry itself.
    const name = path.slice(path.lastIndexOf("/") + 1);
    const suggestions = new Set([
      ...suggestionsFor(violation),
      ...(result.path === path ? [] : fittingPaths(scope, name, kind, true)),
    ]);
    if (suggestions.size > 0) lines.push("", "Valid locations:", ...[...suggestions].map((s) => `  ${s}`));
  }

  const inside = result.inside ?? scope;
  if (inside.rule) {
    lines.push("", "Rules here:", renderTree(asDirectory(inside.directory), inside.rule, inside.bindings, 3));
  }
  return { code: 0, stdout: `${lines.join("\n")}\n` };
}
