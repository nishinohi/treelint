import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { UsageError } from "../config/errors.ts";
import { isInside, toPosix } from "./paths.ts";
import type { Project } from "./project.ts";

/** Paths relative to the project root. An untracked directory is listed once, without its content. */
export interface ChangedPaths {
  added: string[];
  deleted: string[];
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
