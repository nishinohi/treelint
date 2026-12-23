import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";
import { runCheck } from "../src/cli/check.ts";

/** Creates a project from a map of paths. Objects become JSON, and a trailing slash creates a directory. */
export function createProject(files: Record<string, unknown>): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "treelint-")));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  addFiles(root, files);
  return root;
}

export function addFiles(root: string, files: Record<string, unknown>): void {
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(path.endsWith("/") ? file : dirname(file), { recursive: true });
    if (!path.endsWith("/"))
      writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
  }
}

export function git(root: string, ...args: string[]): void {
  const identity = [
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgsign=false",
  ];
  execFileSync("git", [...identity, ...args], { cwd: root, stdio: "ignore" });
}

export function commitAll(root: string): void {
  git(root, "init");
  git(root, "add", "-A");
  git(root, "commit", "-m", "init");
}

export interface JsonReport {
  files: number;
  violations: { type: string; path: string; config: string; expected: string[]; suggestions: string[] }[];
}

export function checkJson(
  root: string,
  options: { cwd?: string; paths?: string[]; changed?: boolean } = {},
): JsonReport {
  const { stdout } = runCheck(options.cwd ?? root, {
    paths: options.paths ?? [],
    changed: options.changed ?? false,
    json: true,
    limit: 0,
  });
  return JSON.parse(stdout ?? "");
}

/** Violations as `type path`, which keeps assertions short. */
export const violationsOf = (root: string, options?: Parameters<typeof checkJson>[1]) =>
  checkJson(root, options).violations.map(({ type, path }) => `${type} ${path}`);
