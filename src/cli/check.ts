import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { UsageError } from "../config/errors.ts";
import { CONFIG_NAME } from "../config/raw.ts";
import { type CheckResult, check, filterChanged } from "../core/check.ts";
import { changedPaths } from "../core/git.ts";
import { isInside, realPath, toPosix } from "../core/paths.ts";
import type { Kind } from "../core/pattern.ts";
import { findProject, type Project } from "../core/project.ts";
import { formatJson, formatReport } from "../reporters/agent.ts";
import { quote } from "../reporters/command.ts";
import type { Output } from "./main.ts";

export interface CheckOptions {
  paths: string[];
  changed: boolean;
  json: boolean;
  limit: number;
}

export function runCheck(cwd: string, options: CheckOptions): Output {
  const project = findProject(cwd);
  const result = options.paths.length > 0 ? checkPaths(project, cwd, options.paths) : check(project);
  if (project.configs.size === 0) throw noConfig(project);
  if (options.changed) {
    result.violations = filterChanged(project, result.violations, changedPaths(project));
  }

  const { violations, files } = result;
  const code = violations.length > 0 ? 1 : 0;
  if (options.json) return { code, stdout: formatJson(violations, files, project) };
  if (code === 0) return { code, stdout: `treelint: OK (${files} files checked)\n` };
  const rerun = ["check", ...options.paths.map(quote), ...(options.changed ? ["--changed"] : [])].join(" ");
  const limit = options.limit === 0 ? violations.length : options.limit;
  return { code, stdout: formatReport(violations, { project, cwd, limit, rerun }) };
}

function checkPaths(project: Project, cwd: string, paths: string[]): CheckResult {
  const total: CheckResult = { violations: [], files: 0 };
  const seen = new Set<string>();
  for (const path of paths) {
    const absolute = resolve(cwd, path);
    if (!existsSync(absolute)) throw new UsageError(`path does not exist: ${path}`);
    const kind: Kind = statSync(absolute).isDirectory() ? "directory" : "file";
    const { violations, files } = check(project, { path: locate(project, absolute), kind });
    total.files += files;
    // Several paths can lead to the same misplaced directory.
    for (const violation of violations) {
      const key = `${violation.type}:${violation.path}`;
      if (!seen.has(key)) total.violations.push(violation);
      seen.add(key);
    }
  }
  return total;
}

export function locate(project: Project, absolute: string): string {
  // The root is a real path, but the given one may lead there through a link.
  const path = isInside(project.root, absolute) ? absolute : realPath(absolute);
  if (!isInside(project.root, path)) {
    throw new UsageError(`path is outside the project root ${project.root}: ${absolute}`);
  }
  return toPosix(project.root, path);
}

export const noConfig = (project: Project) =>
  new UsageError(`no ${CONFIG_NAME} found in or above ${project.root}; run "treelint init" to create one`);
