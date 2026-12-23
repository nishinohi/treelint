import { type Kind, type Pattern, parsePattern } from "../core/pattern.ts";
import { ConfigError } from "./errors.ts";
import { isSetting, type RawDirectory } from "./raw.ts";

export interface Entry {
  pattern: Pattern;
  description: string;
  /** Rules for the content of a directory entry. */
  directory: DirectoryRule | null;
}

export interface DirectoryRule {
  description: string;
  /** Name of the reusable rule this directory was built from. */
  ruleName: string | null;
  /** Undeclared content is accepted. */
  open: boolean;
  /** The config says something about the content, so a nested config must not loosen it. */
  constrained: boolean;
  config: "allow" | "required" | null;
  required: Pattern[];
  /** In the order they were written, for display. */
  entries: Entry[];
  /** Lookup tables used while matching. */
  literals: Record<Kind, Map<string, Entry>>;
  patterns: Record<Kind, Entry[]>;
}

/**
 * Turns the raw tree into matchable rules. Rules may refer to themselves, so the
 * result is a graph: each raw object is compiled once and reused.
 */
export function compileTree(
  tree: RawDirectory,
  rules: Record<string, RawDirectory>,
  display: string,
): DirectoryRule {
  const compiled = new Map<RawDirectory, DirectoryRule>();
  const ruleNames = new Map(Object.entries(rules).map(([name, raw]) => [raw, name]));

  const expand = (raw: RawDirectory, chain: string[]): RawDirectory => {
    const name = raw.$use as string | undefined;
    if (name === undefined) return raw;
    if (chain.includes(name)) {
      throw new ConfigError(`${display}: "$use" forms a loop: ${[...chain, name].join(" -> ")}`);
    }
    const rule = Object.hasOwn(rules, name) ? rules[name] : undefined;
    if (!rule) {
      const known = Object.keys(rules).join(", ") || "none";
      throw new ConfigError(`${display}: "$use" refers to unknown rule "${name}" (defined rules: ${known})`);
    }
    const base = expand(rule, [...chain, name]);
    const required = [...((base.$required as string[]) ?? []), ...((raw.$required as string[]) ?? [])];
    return { ...base, ...raw, ...(required.length > 0 && { $required: required }) };
  };

  const compile = (raw: RawDirectory, isRoot: boolean): DirectoryRule => {
    const cached = compiled.get(raw);
    if (cached) return cached;

    const merged = expand(raw, []);
    // A plain `{ "$use": "x" }` shares the rule itself, which keeps recursive rules small.
    const shared =
      typeof raw.$use === "string" && Object.keys(raw).length === 1 ? rules[raw.$use] : undefined;
    // The root has a different default for `$open`, so it must stay separate.
    if (shared && !isRoot) return compile(shared, false);
    const keys = Object.keys(merged).filter((key) => !isSetting(key));
    const required = [...new Set((merged.$required as string[]) ?? [])];
    const open = (merged.$open as boolean | undefined) ?? (isRoot || keys.length === 0);
    const rule: DirectoryRule = {
      description: (merged.$description as string) ?? "",
      ruleName: ruleNames.get(raw) ?? (raw.$use as string) ?? null,
      open,
      constrained: !open || keys.length > 0 || required.length > 0,
      config: (merged.$config as DirectoryRule["config"]) ?? null,
      required: required.map(parsePattern),
      entries: [],
      literals: { file: new Map(), directory: new Map() },
      patterns: { file: [], directory: [] },
    };
    compiled.set(raw, rule);

    // Requiring something implies allowing it.
    for (const key of [...keys, ...required.filter((name) => !keys.includes(name))]) {
      const value = merged[key] ?? "";
      const pattern = parsePattern(key);
      const directory =
        pattern.kind === "directory"
          ? compile(typeof value === "string" ? { $description: value } : (value as RawDirectory), false)
          : null;
      const entry: Entry = {
        pattern,
        directory,
        description: directory ? directory.description : (value as string),
      };
      rule.entries.push(entry);
      if (pattern.rank === 0) {
        rule.literals[pattern.kind].set(
          pattern.tokens.map((t) => (t.type === "literal" ? t.value : "")).join(""),
          entry,
        );
      } else {
        rule.patterns[pattern.kind].push(entry);
      }
    }
    for (const kind of ["file", "directory"] as const) {
      rule.patterns[kind].sort(
        (a, b) => a.pattern.rank - b.pattern.rank || b.pattern.literalLength - a.pattern.literalLength,
      );
    }
    return rule;
  };

  const root = compile(tree, true);
  checkReferences(root, display);
  return root;
}

/** Every `{Name}` needs an ancestor directory that captures `{Name:case}`. */
function checkReferences(root: DirectoryRule, display: string): void {
  const visited = new Map<DirectoryRule, Set<string>>();
  const visit = (rule: DirectoryRule, bound: ReadonlySet<string>, path: string) => {
    const key = [...bound].toSorted().join();
    const seen = visited.get(rule) ?? new Set();
    if (seen.has(key)) return;
    visited.set(rule, seen.add(key));

    for (const { pattern, directory } of rule.entries) {
      const next = new Set(bound);
      for (const token of pattern.tokens) {
        if (token.type === "reference" && !bound.has(token.name)) {
          throw new ConfigError(
            `${display}: "${path}${pattern.key}" uses {${token.name}}, but no parent directory captures it; ` +
              `write {${token.name}:pascal} (or another case) to accept any name`,
          );
        }
        if (token.type === "capture") next.add(token.name);
      }
      if (directory) visit(directory, next, `${path}${pattern.key}`);
    }
  };
  visit(root, new Set(), "");
}
