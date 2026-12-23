import type { DirectoryRule } from "../config/compile.ts";
import { asDirectory, join } from "./paths.ts";
import {
  type Binding,
  type Bindings,
  formatPattern,
  type Kind,
  matchPattern,
  type Pattern,
  repairName,
} from "./pattern.ts";

const MAX_SUGGESTIONS = 5;
const MAX_DEPTH = 8;

interface Search {
  name: string;
  kind: Kind;
  /** Accept a name that has to be rewritten, and stop at the closest level that has one. */
  repair: boolean;
  /** Without repair, skip patterns such as `{name:kebab}.ts` that say little about the purpose. */
  distinctive: boolean;
  found: Set<string>;
}

/** Places below `directory` where the entry would be valid. Closest ones come first. */
export function suggestPaths(
  rule: DirectoryRule,
  bindings: Bindings,
  directory: string,
  name: string,
  kind: Kind,
  repair: boolean,
  distinctive = false,
): string[] {
  const search: Search = { name, kind, repair, distinctive, found: new Set() };
  let level = [{ rule, bindings, directory, path: [rule] }];
  // Breadth first, so that nearby places win when the list is cut.
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth++) {
    const next: typeof level = [];
    for (const place of level) {
      collect(search, place.rule, place.bindings, place.directory, depth);
      for (const { pattern, directory: child } of place.rule.entries) {
        if (!child || place.path.includes(child)) continue;
        next.push({
          rule: child,
          bindings: withoutCaptures(place.bindings, pattern),
          directory: join(place.directory, formatPattern(pattern, place.bindings).slice(0, -1)),
          path: [...place.path, child],
        });
      }
    }
    if (search.found.size >= (repair ? 1 : MAX_SUGGESTIONS)) break;
    level = next;
  }
  return [...search.found].slice(0, MAX_SUGGESTIONS);
}

/** The name itself says something, as in `use{Name:pascal}.ts`, not only the extension. */
function isDistinctive({ tokens, rank }: Pattern): boolean {
  if (rank === 0) return true;
  const stem = tokens.map((token) => (token.type === "literal" ? token.value : "{}")).join("");
  return /[A-Za-z0-9]/.test(stem.split(".")[0] ?? "");
}

/** Names captured by the pattern become unknown again, even if an outer directory bound them. */
export function withoutCaptures(bindings: Bindings, pattern: Pattern): Bindings {
  const next: Record<string, Binding> = { ...bindings };
  for (const token of pattern.tokens) if (token.type === "capture") delete next[token.name];
  return next;
}

function collect(
  search: Search,
  rule: DirectoryRule,
  bindings: Bindings,
  directory: string,
  depth: number,
): void {
  const fit = (pattern: Pattern): string | null => {
    // Patterns such as `*` fit everything and would only add noise.
    if (pattern.kind !== search.kind || pattern.rank === 2) return null;
    // Nearly any directory name fits a placeholder somewhere, which says nothing about its purpose.
    if (search.kind === "directory" && pattern.rank !== 0 && depth > 0) return null;
    if (search.distinctive && !isDistinctive(pattern)) return null;
    if (matchPattern(pattern, search.name, bindings)) return search.name;
    // A typo is only plausible where the entry already is.
    if (depth > 0 && pattern.rank === 0) return null;
    return search.repair ? (repairName(pattern, search.name, bindings)?.name ?? null) : null;
  };
  const add = (path: string) => search.found.add(search.kind === "directory" ? asDirectory(path) : path);

  for (const { pattern, directory: child } of rule.entries) {
    const name = fit(pattern);
    if (name !== null) add(join(directory, name));

    // `button.tsx` belongs in `Button/Button.tsx` when the directory name is repeated below it.
    if (!child || search.kind !== "file") continue;
    const captures = pattern.tokens.filter((token) => token.type === "capture");
    const target = captures[0];
    if (captures.length !== 1 || !target) continue;
    const outer = withoutCaptures(bindings, pattern);
    for (const inner of child.entries) {
      const repeats = inner.pattern.tokens.some((t) => t.type === "reference" && t.name === target.name);
      if (!repeats || inner.pattern.kind !== "file") continue;
      const repaired = repairName(inner.pattern, search.name, outer, target);
      if (!repaired || (!search.repair && repaired.name !== search.name)) continue;
      // Inside the directory the captured name is known, so write it as a reference.
      const known: Pattern = {
        ...pattern,
        tokens: pattern.tokens.map((t) => (t === target ? { type: "reference", name: t.name } : t)),
      };
      add(`${join(directory, formatPattern(known, repaired.bindings))}${repaired.name}`);
    }
  }
}
