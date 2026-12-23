import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Check, parseChanges, planChecks } from "./checks.ts";

const ROOT = resolve(import.meta.dirname, "..");
/** Claude Code cuts hook output at 10,000 characters. */
const MAX_OUTPUT = 1500;

interface Result {
  code: number;
  output: string;
}

function run(command: string, args: string[]): Promise<Result> {
  const file =
    command === "git"
      ? "git"
      : command === "node"
        ? process.execPath
        : join(ROOT, "node_modules/.bin", command);
  return new Promise((done, fail) => {
    execFile(file, args, { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      // A string code such as ENOENT means that the tool did not start, which is no finding.
      if (error && typeof error.code !== "number") fail(error);
      else done({ code: error ? Number(error.code) : 0, output: stdout + stderr });
    });
  });
}

function describe(check: Check, result: Result): string {
  // treelint is not installed in its own repository, so print the command that works here.
  const output = result.output.trim().replaceAll("pnpm exec treelint", "node src/cli/main.ts");
  const text = output.length > MAX_OUTPUT ? `${output.slice(0, MAX_OUTPUT)}\n... (truncated)` : output;
  return `## ${check.name}\n${text}${check.fix ? `\nAutomatic fix: ${check.fix}` : ""}`;
}

async function main(): Promise<void> {
  const input = JSON.parse(readFileSync(0, "utf8")) as { stop_hook_active?: boolean };
  const status = await run("git", [
    "--no-optional-locks",
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
  ]);
  if (status.code !== 0) throw new Error(status.output);

  const checks = planChecks(parseChanges(status.output));
  const results = await Promise.all(
    checks.map(async (check) => ({ check, result: await run(check.command, check.args) })),
  );
  const failed = results.filter(({ result }) => result.code !== 0);
  if (failed.length === 0) return;

  const report = failed.map(({ check, result }) => describe(check, result)).join("\n\n");
  // Block only once per turn: when Claude is already continuing because of this
  // hook, let it stop and show the remaining problems to the user.
  const response = input.stop_hook_active
    ? { systemMessage: `Static analysis still fails:\n\n${report}` }
    : {
        decision: "block",
        reason: `Static analysis failed for the changed files. Fix the cause; do not disable rules.\n\n${report}`,
      };
  process.stdout.write(`${JSON.stringify(response)}\n`);
}

// Exit code 1 does not block, so a broken setup cannot trap Claude in a loop.
main().catch((error: unknown) => {
  process.stderr.write(`stop hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
