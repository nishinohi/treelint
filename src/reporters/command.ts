import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Project } from "../core/project.ts";

const RUNNERS: [lockfile: string, command: string][] = [
  ["pnpm-lock.yaml", "pnpm exec treelint"],
  ["yarn.lock", "yarn treelint"],
  ["bun.lock", "bunx treelint"],
  ["bun.lockb", "bunx treelint"],
];

/** The command an agent can run as is in this repository. */
export function treelintCommand(project: Project): string {
  for (let directory = project.root; ; directory = dirname(directory)) {
    for (const [lockfile, command] of RUNNERS) {
      if (existsSync(join(directory, lockfile))) return command;
    }
    if (directory === (project.gitRoot ?? project.root) || dirname(directory) === directory) break;
  }
  return "npx treelint";
}

/** Paths such as `app/(shop)/[slug]` need quotes in a shell. */
export function quote(path: string): string {
  return /^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}
