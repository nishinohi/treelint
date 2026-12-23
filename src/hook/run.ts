import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { Output } from "../cli/main.ts";
import { ConfigError } from "../config/errors.ts";
import { CONFIG_NAME } from "../config/raw.ts";
import { check, filterChanged } from "../core/check.ts";
import { changedPaths } from "../core/git.ts";
import { toPosix } from "../core/paths.ts";
import { findProject } from "../core/project.ts";
import { formatReport } from "../reporters/agent.ts";

/** Hook output takes up the agent's context, so it stays short. */
const LIMIT = 20;
const SILENT: Output = { code: 0 };

export interface HookInput {
  cwd?: string;
  stop_hook_active?: boolean;
  tool_name?: string;
  tool_input?: { file_path?: string; old_string?: string };
  tool_response?: { type?: string } | string;
}

/** Exit code 2 is what makes Claude Code show stderr to the agent. */
const block = (stderr: string): Output => ({ code: 2, stderr });

/**
 * Checks the one file that was just written. Missing files are not reported,
 * because the agent may be about to create them.
 */
export function postToolUse(input: HookInput, fallbackCwd: string): Output {
  const cwd = real(input.cwd ?? fallbackCwd);
  const filePath = input.tool_input?.file_path;
  if (!filePath) return SILENT;
  const absolute = resolve(cwd, filePath);
  if (!existsSync(absolute)) return SILENT;
  const file = join(real(dirname(absolute)), basename(absolute));
  const project = findProject(dirname(file));

  if (basename(file) === CONFIG_NAME) {
    try {
      project.loadConfigAt(toPosix(project.root, dirname(file)));
    } catch (error) {
      if (error instanceof ConfigError) return block(`treelint: invalid config\n\n${error.message}\n`);
      throw error;
    }
  } else if (!mayCreateFile(input)) {
    return SILENT;
  }
  const { violations } = check(project, { path: toPosix(project.root, file), kind: "file" });
  return violations.length > 0 ? block(formatReport(violations, { project, cwd, limit: LIMIT })) : SILENT;
}

/** Changing a file that already existed is no reason to complain about where it is. */
function mayCreateFile({ tool_name, tool_input, tool_response }: HookInput): boolean {
  if (tool_name === "Edit") return tool_input?.old_string === "";
  return typeof tool_response !== "object" || tool_response?.type !== "update";
}

/** Checks everything that changed since the last commit, including missing files. */
export function stop(input: HookInput, fallbackCwd: string): Output {
  const cwd = real(input.cwd ?? fallbackCwd);
  const here = findProject(cwd);
  // Start at the repository root, so that the agent's current directory does not matter.
  const project = here.gitRoot ? findProject(here.gitRoot) : here;

  let report: string;
  try {
    let { violations } = check(project);
    if (violations.length > 0 && project.gitRoot) {
      violations = filterChanged(project, violations, changedPaths(project));
    }
    if (violations.length === 0) return SILENT;
    report = formatReport(violations, { project, cwd, limit: LIMIT });
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    report = `treelint: invalid config\n\n${error.message}\n`;
  }

  // Send the agent back once. After that, let it stop and tell the user instead of looping.
  if (input.stop_hook_active) {
    return { code: 0, stdout: `${JSON.stringify({ systemMessage: report })}\n` };
  }
  return block(report);
}

function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
