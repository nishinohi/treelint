export interface Change {
  path: string;
  /** Added, deleted or renamed, rather than edited. */
  structural: boolean;
  deleted: boolean;
}

export interface Check {
  name: string;
  /** Binary in node_modules/.bin, or "node". */
  command: string;
  args: string[];
  /** Command that repairs what can be repaired automatically. */
  fix?: string;
}

const isProse = (path: string) => path.endsWith(".md");
const isCode = (path: string) => /\.[cm]?[jt]s$/.test(path);

/** Reads `git status --porcelain=v1 -z --untracked-files=all`. */
export function parseChanges(output: string): Change[] {
  const changes: Change[] = [];
  const fields = output.split("\0").filter(Boolean);
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i] ?? "";
    const status = field.slice(0, 2);
    const deleted = status.includes("D");
    changes.push({ path: field.slice(3), structural: /[?ADRC]/.test(status), deleted });
    if (/[RC]/.test(status)) {
      const source = fields[++i];
      if (source && status.includes("R")) changes.push({ path: source, structural: true, deleted: true });
    }
  }
  return changes;
}

/** Selects only the checks whose result can depend on the changed files. */
export function planChecks(changes: Change[]): Check[] {
  const checks: Check[] = [];
  const changed = (...paths: string[]) => changes.some(({ path }) => paths.includes(path));
  const existing = changes.filter(({ deleted }) => !deleted).map(({ path }) => path);
  // A changed setting can affect every file.
  const targets = (config: string[], files: string[], all: string[]) => (changed(...config) ? all : files);

  const prose = targets([".textlintrc.json", ".textlintignore"], existing.filter(isProse), ["**/*.md"]);
  if (prose.length > 0) {
    checks.push({ name: "textlint", command: "textlint", args: prose, fix: "pnpm textlint --fix" });
  }

  // Text changes stop here.
  if (changes.every(({ path }) => isProse(path))) return checks;

  const code = targets([".oxlintrc.json"], existing.filter(isCode), ["."]);
  if (code.length > 0) {
    const args = ["--format=agent", "--no-error-on-unmatched-pattern", ...code];
    checks.push({ name: "oxlint", command: "oxlint", args, fix: "pnpm lint --fix" });
  }

  const formatted = targets(
    [".prettierrc.json", ".prettierignore"],
    existing.filter((path) => !isProse(path)),
    ["."],
  );
  if (formatted.length > 0) {
    const args = ["--list-different", "--ignore-unknown", "--no-error-on-unmatched-pattern", ...formatted];
    checks.push({ name: "prettier (unformatted files)", command: "prettier", args, fix: "pnpm format" });
  }

  const codeChanged = changes.some(({ path }) => isCode(path)) || changed("package.json", "pnpm-lock.yaml");
  if (codeChanged || changed("tsconfig.json")) {
    checks.push({ name: "typecheck", command: "tsc", args: ["--noEmit"] });
  }
  if (codeChanged || changed("knip.json")) {
    checks.push({ name: "knip (dead code)", command: "knip", args: ["--no-progress"] });
  }
  if (changes.some(({ structural }) => structural) || changed("treelint.jsonc")) {
    checks.push({ name: "treelint", command: "node", args: ["src/cli/main.ts", "check", "--changed"] });
  }
  return checks;
}
