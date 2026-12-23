import { join as joinNative } from "node:path";
import { displayPath, suggestionsFor, type Violation } from "../core/check.ts";
import { asDirectory, isInside, toPosix } from "../core/paths.ts";
import { formatPattern } from "../core/pattern.ts";
import { findProject, type Project } from "../core/project.ts";
import { quote, treelintCommand } from "./command.ts";

const MAX_EXPECTED = 10;

export interface ReportOptions {
  project: Project;
  /** Where the reader is. Paths are relative to it, or to the project root if some are elsewhere. */
  cwd: string;
  /** Maximum number of violations to describe. */
  limit: number;
  /** What was checked, to repeat the same check without a limit. Paths are absolute. */
  scope: { paths: string[]; changed: boolean };
}

type Show = (path: string, directory?: boolean) => string;
type Group = [Violation, ...Violation[]];

/**
 * The report is read by an AI agent. It states each problem, what would be valid,
 * and which commands give more detail, in as few tokens as possible.
 */
export function formatReport(violations: Violation[], options: ReportOptions): string {
  const { project, limit, scope } = options;
  const [first] = violations;
  if (!first) return "";
  // From elsewhere, such as a submodule, the commands would find another project.
  // Paths such as "../../../docs/" are hard to read, so avoid them as well.
  const inPlace =
    findProject(options.cwd).root === project.root &&
    violations.every((violation) => isInside(options.cwd, joinNative(project.root, violation.path)));
  const cwd = inPlace ? options.cwd : project.root;
  const command = `${inPlace ? "" : `cd ${quote(cwd)} && `}${treelintCommand(project)}`;
  const show: Show = (path, directory = path.endsWith("/")) => {
    const shown = toPosix(cwd, joinNative(project.root, path));
    return directory ? asDirectory(shown) : shown;
  };

  const blocks = groupByRule(violations.slice(0, limit)).map((group) => describeGroup(group, show));
  const hidden = violations.length - limit;
  const paths = scope.paths.map((path) => quote(toPosix(cwd, path) || "."));
  const rerun = ["check", ...paths, ...(scope.changed ? ["--changed"] : []), "--limit=0"].join(" ");
  if (hidden > 0) blocks.push(`... and ${hidden} more. Run: ${command} ${rerun}`);

  const configs = new Set(violations.flatMap((v) => (v.scope.config ? [show(v.scope.config.display)] : [])));
  const next = [
    `- Expected structure: ${command} tree ${quote(show(first.directory, true))}`,
    "- Fix the files: move or rename them and update imports, or add what is missing.",
    `- Do not edit ${[...configs].join(" or ")} or add ignores just to pass. If the structure itself should change, ask the user.`,
  ];
  if (first.type === "unexpected") {
    next.unshift(
      `- Rules for one path: ${command} explain ${quote(show(first.path, first.kind === "directory"))}`,
    );
  }
  const count = `${violations.length} directory structure violation${violations.length === 1 ? "" : "s"}`;
  return `treelint: ${count}${inPlace ? "" : ` (paths are relative to ${cwd})`}\n\n${blocks.join("\n\n")}\n\nNext:\n${next.join("\n")}\n`;
}

function groupByRule(violations: Violation[]): Group[] {
  const groups = new Map<string, Group>();
  for (const violation of violations) {
    const key = `${violation.type}:${violation.directory}`;
    const group = groups.get(key);
    if (group) group.push(violation);
    else groups.set(key, [violation]);
  }
  return [...groups.values()];
}

function describeGroup(group: Group, show: Show): string {
  const [first] = group;
  const directory = show(first.directory, true);
  const nameOf = (v: Violation) => show(v.path, v.kind === "directory");

  switch (first.type) {
    case "unexpected": {
      const lines = group.map((violation) => {
        const suggestions = suggestionsFor(violation).map((path) => show(path));
        const hint = suggestions.length > 0 ? `\n  suggest:  ${suggestions.join("\n         or ")}` : "";
        return nameOf(violation) + hint;
      });
      const subject = group.length > 1 ? "these are" : `this ${first.kind} is`;
      return `${lines.join("\n")}\n  problem:  ${subject} not allowed in ${directory}\n  expected: ${expectedIn(first)}`;
    }
    case "missing":
      return `${directory}\n  problem:  required content is missing\n  create:   ${group.map(nameOf).join("\n            ")}`;
    case "config-not-allowed":
      return [
        nameOf(first),
        "  problem:  the parent config defines this directory, so it cannot have its own config",
        `  fix:      remove the file; only the user may opt in, with "$config": "allow" in ${show(first.scope.config?.display ?? "")}`,
      ].join("\n");
    case "config-missing":
      return `${directory}\n  problem:  this directory must have its own config\n  create:   ${nameOf(first)}`;
  }
}

function expectedIn({ scope }: Violation): string {
  const names = expectedNames(scope);
  if (names.length === 0) return "nothing (the directory must stay empty)";
  const hidden = names.length - MAX_EXPECTED;
  return names.slice(0, MAX_EXPECTED).join(" | ") + (hidden > 0 ? ` | ... ${hidden} more` : "");
}

const expectedNames = (scope: Violation["scope"]) =>
  (scope.rule?.entries ?? []).map(({ pattern }) => formatPattern(pattern, scope.bindings));

export function formatJson(violations: Violation[], files: number, project: Project): string {
  const report = {
    root: project.root,
    files,
    violations: violations.map((violation) => ({
      type: violation.type,
      path: displayPath(violation.path, violation.kind),
      directory: asDirectory(violation.directory),
      config: violation.scope.config?.display ?? null,
      expected: violation.type === "unexpected" ? expectedNames(violation.scope) : [],
      suggestions: suggestionsFor(violation),
    })),
  };
  return `${JSON.stringify(report, null, 2)}\n`;
}
