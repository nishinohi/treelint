#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { ConfigError, UsageError } from "../config/errors.ts";
import { type HookInput, postToolUse, stop } from "../hook/run.ts";
import { runCheck } from "./check.ts";
import { runExplain } from "./explain.ts";
import { runInit } from "./init.ts";
import { DEFAULT_OUT, runTree } from "./tree.ts";

export interface Output {
  code: number;
  stdout?: string;
  stderr?: string;
}

const HELP = `treelint - checks the directory structure against treelint.jsonc

Usage:
  treelint check [paths...]     Check the project, or only the given paths
      --changed                 Report only problems caused by uncommitted changes
      --json                    Machine-readable output
      --limit=<n>               Describe at most n violations (default 50, 0 = all)
  treelint tree [path]          Print the expected structure
      --out[=<file>]            Write it to a file (default ${DEFAULT_OUT})
  treelint explain <path>       Show the rules for a path, which need not exist yet
  treelint init                 Create a starter config
      --skill                   Also install the Claude Code skill for writing configs
      --hooks                   Also add the Claude Code hooks to .claude/settings.json
  treelint hook <event>         Run as a Claude Code hook: post-tool-use or stop

Exit codes: 0 = OK, 1 = violations found, 2 = invalid config or usage
`;

function run(argv: string[], cwd: string): Output {
  const [command, ...rest] = argv;
  switch (command) {
    case "check": {
      const { values, positionals } = parse(rest, {
        changed: { type: "boolean" },
        json: { type: "boolean" },
        limit: { type: "string" },
      });
      const limit = Number(values.limit ?? 50);
      if (!Number.isInteger(limit) || limit < 0)
        throw new UsageError("--limit must be 0 or a positive integer");
      return runCheck(cwd, {
        paths: positionals,
        changed: values.changed === true,
        json: values.json === true,
        limit,
      });
    }
    case "tree": {
      // parseArgs has no options with an optional value. "--out=" selects the default file.
      const next = rest[rest.indexOf("--out") + 1];
      if (
        rest.includes("--out") &&
        next !== undefined &&
        !next.startsWith("-") &&
        !statSync(resolve(cwd, next), { throwIfNoEntry: false })?.isDirectory()
      ) {
        throw new UsageError(`use --out=${next} to choose the file, or put the path to print before --out`);
      }
      const args = rest.map((arg) => (arg === "--out" ? "--out=" : arg));
      const { values, positionals } = parse(args, { out: { type: "string" } });
      if (positionals.length > 1)
        throw new UsageError("tree takes one path; use --out=<file> to choose the file");
      return runTree(cwd, { path: positionals[0], out: values.out as string | undefined });
    }
    case "explain": {
      const { positionals } = parse(rest, {});
      const [path] = positionals;
      if (path === undefined || positionals.length > 1)
        throw new UsageError("explain takes exactly one path");
      return runExplain(cwd, path);
    }
    case "init": {
      const { values, positionals } = parse(rest, { skill: { type: "boolean" }, hooks: { type: "boolean" } });
      if (positionals.length > 0) throw new UsageError("init takes no arguments");
      return runInit(cwd, { skill: values.skill === true, hooks: values.hooks === true });
    }
    case "hook":
      return runHook(rest[0], cwd);
    case "--version":
    case "-v": {
      const manifest = readFileSync(new URL("../package.json", import.meta.url), "utf8");
      return { code: 0, stdout: `${JSON.parse(manifest).version}\n` };
    }
    case undefined:
    case "help":
    case "--help":
    case "-h":
      return { code: 0, stdout: HELP };
    default:
      throw new UsageError(`unknown command "${command}"; run "treelint --help"`);
  }
}

function parse(args: string[], options: Record<string, { type: "boolean" | "string" }>) {
  try {
    return parseArgs({ args, options, allowPositionals: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

function runHook(event: string | undefined, cwd: string): Output {
  const handler = event === "post-tool-use" ? postToolUse : event === "stop" ? stop : null;
  // Exit code 2 would block the agent, so a broken hook setup must not use it.
  if (!handler)
    return { code: 1, stderr: `treelint: unknown hook event "${event}"; use post-tool-use or stop\n` };
  try {
    return handler(JSON.parse(readFileSync(0, "utf8")) as HookInput, cwd);
  } catch (error) {
    return { code: 1, stderr: `treelint: hook failed: ${(error as Error).message}\n` };
  }
}

function main(): Output {
  const argv = process.argv.slice(2);
  if (argv.length > 1 && argv.includes("--help")) return { code: 0, stdout: HELP };
  try {
    return run(argv, process.cwd());
  } catch (error) {
    if (error instanceof ConfigError)
      return { code: 2, stderr: `treelint: invalid config\n\n${error.message}\n` };
    if (error instanceof UsageError) return { code: 2, stderr: `treelint: ${error.message}\n` };
    // Exit code 1 means violations, so a crash must not use it.
    return { code: 2, stderr: `treelint: internal error\n${(error as Error).stack}\n` };
  }
}

const output = main();
if (output.stdout) process.stdout.write(output.stdout);
if (output.stderr) process.stderr.write(output.stderr);
process.exitCode = output.code;
