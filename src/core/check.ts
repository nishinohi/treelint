import { type Dirent, readdirSync, statSync } from "node:fs";
import { join as joinNative } from "node:path";
import { CONFIG_NAME } from "../config/raw.ts";
import type { ChangedPaths } from "./git.ts";
import { asDirectory, isWithin, join, parent } from "./paths.ts";
import { formatPattern, type Kind, matchPattern } from "./pattern.ts";
import { classify, enterDirectory, isIgnored, type Project, rootScope, type Scope } from "./project.ts";
import { suggestPaths } from "./suggest.ts";

export type ViolationType = "unexpected" | "missing" | "config-not-allowed" | "config-missing";

export interface Violation {
  type: ViolationType;
  kind: Kind;
  /** Relative to the project root; may contain placeholders for missing entries. */
  path: string;
  /** Directory whose rule was violated. */
  directory: string;
  scope: Scope;
}

export interface CheckResult {
  violations: Violation[];
  files: number;
}

/** Checks everything below the project root, or only below `target`. */
export function check(project: Project, target?: { path: string; kind: Kind }): CheckResult {
  const result: CheckResult = { violations: [], files: 0 };
  if (!target || target.path === "") {
    walk(project, rootScope(project), result);
    return result;
  }

  const resolved = resolvePath(project, target.path, target.kind);
  if (resolved.status === "ignored") return result;
  if (resolved.status === "unexpected") {
    result.violations.push(unexpected(resolved.scope, resolved.path, resolved.kind));
  } else if (resolved.configProblem) {
    result.violations.push(resolved.configProblem);
  }
  if (target.kind === "file") {
    result.files = 1;
  } else if (resolved.inside) {
    walk(project, resolved.inside, result);
  }
  return result;
}

export interface ResolvedPath {
  status: "allowed" | "open" | "unexpected" | "ignored";
  /** The first path that is not allowed, or the requested one. */
  path: string;
  kind: Kind;
  description: string;
  /** Directory whose rule decided the result. */
  scope: Scope;
  /** Rules inside the requested directory, when it is not rejected or ignored. */
  inside: Scope | null;
  configProblem: Violation | null;
}

/** Follows a path from the project root without reading unrelated directories. It need not exist. */
export function resolvePath(project: Project, path: string, kind: Kind): ResolvedPath {
  let scope = rootScope(project);
  const segments = path.split("/").filter(Boolean);
  const state: ResolvedPath = {
    status: scope.rule ? "allowed" : "open",
    path,
    kind,
    description: scope.rule?.description ?? "",
    scope,
    inside: null,
    configProblem: null,
  };
  let current = "";

  for (const [i, name] of segments.entries()) {
    const segmentKind: Kind = i === segments.length - 1 ? kind : "directory";
    current = join(current, name);
    state.scope = scope;
    if (isIgnored(scope, current, name, segmentKind)) {
      return { ...state, status: "ignored", path: current, kind: segmentKind };
    }
    if (name === CONFIG_NAME && segmentKind === "file") {
      if (scope.configProblem === "not-allowed") state.configProblem = configViolation(scope);
      return { ...state, status: "allowed", description: "treelint config" };
    }
    const found = classify(scope, name, segmentKind);
    if (found.type === "unexpected") {
      return { ...state, status: "unexpected", path: current, kind: segmentKind };
    }
    const matched = found.type === "match";
    state.status = matched ? "allowed" : "open";
    state.description = matched ? found.entry.description : "";
    if (segmentKind === "directory") {
      scope = enterDirectory(project, scope, current, {
        rule: matched ? found.entry.directory : null,
        bindings: matched ? found.bindings : {},
      });
    }
  }
  state.inside = kind === "directory" ? scope : null;
  return state;
}

function walk(project: Project, scope: Scope, result: CheckResult, entries?: Dirent[]): void {
  const { directory, rule } = scope;
  const present: { name: string; kind: Kind }[] = [];
  const hidden: typeof present = [];

  if (scope.configProblem) result.violations.push(configViolation(scope));

  for (const child of entries ?? readDirectory(project, directory)) {
    const { name } = child;
    const path = join(directory, name);
    const kind = kindOf(project, path, child);
    if (isIgnored(scope, path, name, kind)) {
      hidden.push({ name, kind });
      continue;
    }
    if (kind === "file") {
      result.files++;
      if (name === CONFIG_NAME) {
        present.push({ name, kind });
        continue;
      }
    }
    const found = classify(scope, name, kind);
    if (found.type === "unexpected") {
      // Leftovers such as `old-package/node_modules` are invisible to Git, so do not report them.
      if (kind === "directory" && contentOf(project, scope, path) === "ignored") continue;
      result.violations.push(unexpected(scope, path, kind));
      continue;
    }
    present.push({ name, kind });
    // Linked directories are checked by name only; following them could loop.
    if (kind === "directory" && !child.isSymbolicLink()) {
      const match =
        found.type === "match"
          ? { rule: found.entry.directory, bindings: found.bindings }
          : { rule: null, bindings: {} };
      const inner = readDirectory(project, path);
      const names = new Set(inner.map((entry) => entry.name));
      walk(project, enterDirectory(project, scope, path, match, names), result, inner);
    }
  }

  if (!rule || (present.length === 0 && hidden.length > 0)) return;
  for (const pattern of rule.required) {
    // An ignored file is not checked, but it does exist.
    const exists = [...present, ...hidden].some(
      ({ name, kind }) => kind === pattern.kind && matchPattern(pattern, name, scope.bindings),
    );
    if (exists) continue;
    const name = formatPattern(pattern, scope.bindings).replace(/\/$/, "");
    result.violations.push({
      type: "missing",
      kind: pattern.kind,
      path: join(directory, name),
      directory,
      scope,
    });
  }
}

function unexpected(scope: Scope, path: string, kind: Kind): Violation {
  return { type: "unexpected", kind, path, directory: scope.directory, scope };
}

function configViolation(scope: Scope): Violation {
  return {
    type: scope.configProblem === "missing" ? "config-missing" : "config-not-allowed",
    kind: "file",
    path: join(scope.directory, CONFIG_NAME),
    directory: scope.directory,
    scope,
  };
}

function readDirectory(project: Project, directory: string): Dirent[] {
  try {
    return readdirSync(joinNative(project.root, directory), { withFileTypes: true }).toSorted((a, b) =>
      a.name < b.name ? -1 : 1,
    );
  } catch (error) {
    // The tree can change while it is being read, and some directories may be private.
    const { code } = error as NodeJS.ErrnoException;
    if (directory !== "" && (code === "ENOENT" || code === "EACCES" || code === "EPERM")) return [];
    throw error;
  }
}

function kindOf(project: Project, path: string, entry: Dirent): Kind {
  if (!entry.isSymbolicLink()) return entry.isDirectory() ? "directory" : "file";
  try {
    return statSync(joinNative(project.root, path)).isDirectory() ? "directory" : "file";
  } catch {
    return "file";
  }
}

type Content = "files" | "ignored" | "empty";

function contentOf(project: Project, scope: Scope, directory: string): Content {
  let content: Content = "empty";
  for (const child of readDirectory(project, directory)) {
    const path = join(directory, child.name);
    const kind = kindOf(project, path, child);
    let inner: Content = "files";
    if (isIgnored(scope, path, child.name, kind)) inner = "ignored";
    else if (kind === "directory" && !child.isSymbolicLink()) inner = contentOf(project, scope, path);
    if (inner === "files") return "files";
    if (inner === "ignored") content = "ignored";
  }
  return content;
}

/** True when `accept` holds for every file below the directory that is not ignored. */
function everyFile(
  project: Project,
  scope: Scope,
  directory: string,
  accept: (path: string) => boolean,
): boolean {
  return readDirectory(project, directory).every((child) => {
    const path = join(directory, child.name);
    const kind = kindOf(project, path, child);
    if (isIgnored(scope, path, child.name, kind)) return true;
    if (kind === "directory" && !child.isSymbolicLink()) return everyFile(project, scope, path, accept);
    return accept(path);
  });
}

/** Keeps the violations that the given changes caused, so that older ones do not block new work. */
export function filterChanged(project: Project, violations: Violation[], changes: ChangedPaths): Violation[] {
  // Git does not list empty directories, so an empty one always counts as new.
  const isEmpty = (scope: Scope, directory: string) =>
    directory !== "" && contentOf(project, scope, directory) === "empty";

  const added = new Set(changes.added);
  const isAdded = (path: string): boolean => added.has(path) || (path !== "" && isAdded(parent(path)));
  // Git lists staged files one by one, so a new directory shows only in its content.
  const isNew = (scope: Scope, directory: string) =>
    changes.added.some((path) => isWithin(path, directory)) && everyFile(project, scope, directory, isAdded);

  return violations.filter(({ type, path, kind, directory, scope }) => {
    if (type === "missing" || type === "config-missing") {
      return (
        changes.added.some((item) => parent(item) === directory || isWithin(directory, item)) ||
        changes.deleted.some((item) => parent(item) === directory || isWithin(item, path)) ||
        isEmpty(scope, directory) ||
        isNew(scope, directory)
      );
    }
    return (
      changes.added.some((item) => isWithin(item, path) || isWithin(path, item)) ||
      (kind === "directory" && isEmpty(scope, path))
    );
  });
}

/** Valid locations for a misplaced entry: near it first, then anywhere under the same config. */
export function suggestionsFor({ type, path, kind, scope }: Violation): string[] {
  if (type !== "unexpected" || !scope.rule) return [];
  const name = path.slice(path.lastIndexOf("/") + 1);
  const near = suggestPaths(scope.rule, scope.bindings, scope.directory, name, kind, true);
  if (near.length > 0) return near;

  // Directories that accept anything, such as `src/` of a package. With several
  // of them the purpose decides, which only the reader of the report knows.
  const open = scope.rule.entries.filter(({ pattern, directory }) => pattern.rank === 0 && directory?.open);
  const [only] = open;
  if (kind === "file" && only && open.length === 1) {
    return [`${join(scope.directory, only.pattern.key)}${name}`];
  }
  return fittingPaths(scope, name, kind, open.length === 0);
}

/**
 * Places anywhere under the config where the entry fits as it is, closest first.
 * With `generic`, patterns that match many names count too, but only in the same
 * top-level directory: a component of one package does not belong in another app.
 */
export function fittingPaths(scope: Scope, name: string, kind: Kind, generic: boolean): string[] {
  if (!scope.config) return [];
  const root = parent(scope.config.display);
  const { tree } = scope.config;
  const found = new Set(suggestPaths(tree, {}, root, name, kind, false, true));
  if (generic) {
    const [top = ""] = scope.directory.slice(root === "" ? 0 : root.length + 1).split("/");
    for (const path of suggestPaths(tree, {}, root, name, kind, false)) {
      if (top !== "" && isWithin(path, join(root, top))) found.add(path);
    }
  }
  return [...found].toSorted((a, b) => sharedDepth(b, scope.directory) - sharedDepth(a, scope.directory));
}

function sharedDepth(a: string, b: string): number {
  const other = b.split("/");
  const difference = a.split("/").findIndex((segment, i) => segment !== other[i]);
  return difference === -1 ? other.length : difference;
}

export const displayPath = (path: string, kind: Kind) => (kind === "directory" ? asDirectory(path) : path);
