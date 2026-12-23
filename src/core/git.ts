import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { env } from "node:process";
import { UsageError } from "../config/errors.ts";
import { isInside, toPosix } from "./paths.ts";
import type { Project } from "./project.ts";

/** Paths relative to the project root. An untracked directory is listed once, without its content. */
export interface ChangedPaths {
  added: string[];
  deleted: string[];
}

export interface GitSettings {
  ignoreCase: boolean;
  /** Content of the ignore files outside the working tree, from lowest to highest priority. */
  excludes: string[];
}

export function readGitSettings(gitRoot: string | null): GitSettings {
  if (!gitRoot) return { ignoreCase: false, excludes: [] };
  const values = new Map<string, string>();
  try {
    const output = execFileSync(
      "git",
      ["config", "-z", "--get-regexp", "^core\\.(ignorecase|excludesfile)$"],
      { cwd: gitRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    for (const field of output.split("\0")) {
      const [key = "", ...value] = field.split("\n");
      values.set(key, value.join("\n"));
    }
  } catch {
    // Git is not installed, or neither value is set.
  }
  const globalFile =
    values.get("core.excludesfile") ?? join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "git/ignore");
  const files = [
    resolve(gitRoot, globalFile.replace(/^~(?=\/)/, homedir())),
    join(commonGitDirectory(gitRoot), "info/exclude"),
  ];
  return {
    ignoreCase: values.get("core.ignorecase") === "true",
    excludes: files.map((file) => readText(file)).filter((text) => text !== null),
  };
}

/** In worktrees and submodules, `.git` is a file that points to the real directory. */
function linkedGitDirectory(gitRoot: string): string | null {
  const target = readText(join(gitRoot, ".git"))?.match(/^gitdir: (.+)$/m)?.[1];
  return target ? resolve(gitRoot, target) : null;
}

function commonGitDirectory(gitRoot: string): string {
  const directory = linkedGitDirectory(gitRoot) ?? join(gitRoot, ".git");
  const common = readText(join(directory, "commondir"));
  return common ? resolve(directory, common.trim()) : directory;
}

/** Worktrees have a "commondir" file, submodules do not. */
export function isWorktree(gitRoot: string): boolean {
  const directory = linkedGitDirectory(gitRoot);
  return directory !== null && readText(join(directory, "commondir")) !== null;
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

export function changedPaths(project: Project): ChangedPaths {
  const { gitRoot, root } = project;
  if (!gitRoot) throw new UsageError("--changed needs a Git repository");
  let output: string;
  try {
    output = execFileSync(
      "git",
      // Do not take the index lock: the agent may be running Git at the same time.
      ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal"],
      { cwd: gitRoot, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (error) {
    throw new UsageError(`git status failed: ${(error as Error).message}`);
  }
  return parseStatus(output, (path) => {
    const absolute = join(gitRoot, path);
    // Git lists a new directory once, so the whole project can be inside a listed path.
    if (isInside(absolute, root)) return "";
    return isInside(root, absolute) ? toPosix(root, absolute) : null;
  });
}

/** Content edits are skipped: they cannot change the structure. */
export function parseStatus(output: string, locate: (path: string) => string | null): ChangedPaths {
  const changes: ChangedPaths = { added: [], deleted: [] };
  const push = (list: string[], path: string | undefined) => {
    const located = path === undefined ? null : locate(path.replace(/\/$/, ""));
    if (located !== null) list.push(located);
  };
  const fields = output.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i] as string;
    if (field === "") continue;
    const status = field.slice(0, 2);
    const path = field.slice(3);
    if (/[RC]/.test(status)) {
      const source = fields[++i];
      if (status.includes("R")) push(changes.deleted, source);
    }
    if (status.includes("D")) push(changes.deleted, path);
    else if (/[?ARC]/.test(status)) push(changes.added, path);
  }
  return changes;
}
