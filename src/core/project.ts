import { existsSync, readFileSync } from "node:fs";
import { dirname, join as joinNative } from "node:path";
import ignore, { type Ignore } from "ignore";
import type { DirectoryRule, Entry } from "../config/compile.ts";
import { type LoadedConfig, loadConfig } from "../config/load.ts";
import { CONFIG_NAME } from "../config/raw.ts";
import { type GitSettings, readGitSettings } from "./git.ts";
import { asDirectory, parent, toPosix } from "./paths.ts";
import { type Bindings, type Kind, matchPattern } from "./pattern.ts";

export interface Project {
  /** Directory of the outermost config, or the repository root when only nested configs exist. */
  root: string;
  gitRoot: string | null;
  /** Read on first use, because it starts a process. */
  gitSettings(): GitSettings;
  /** Configs loaded so far, by directory relative to the root. */
  configs: ReadonlyMap<string, LoadedConfig>;
  loadConfigAt(directory: string): LoadedConfig;
}

interface IgnoreRules {
  /** Directory that the patterns are relative to. */
  base: string;
  /** Path from that directory to the project root, for files above the root. */
  prefix: string;
  rules: Ignore;
}

/** What applies inside one directory. `rule` is null where no config constrains the content. */
export interface Scope {
  directory: string;
  config: LoadedConfig | null;
  rule: DirectoryRule | null;
  bindings: Bindings;
  configIgnores: IgnoreRules[];
  gitIgnores: IgnoreRules[];
  /** Problem with the nested config itself, if any. */
  configProblem: "not-allowed" | "missing" | null;
}

export function findProject(start: string): Project {
  let gitRoot: string | null = null;
  let outermost: string | null = null;
  for (let directory = start; ; directory = dirname(directory)) {
    if (existsSync(joinNative(directory, CONFIG_NAME))) outermost = directory;
    if (existsSync(joinNative(directory, ".git"))) {
      gitRoot = directory;
      break;
    }
    if (dirname(directory) === directory) break;
  }
  const root = outermost ?? gitRoot ?? start;
  const configs = new Map<string, LoadedConfig>();
  let settings: GitSettings | undefined;
  return {
    root,
    gitRoot,
    gitSettings() {
      settings ??= readGitSettings(gitRoot);
      return settings;
    },
    configs,
    loadConfigAt(directory) {
      let config = configs.get(directory);
      if (!config) {
        config = loadConfig(joinNative(root, directory, CONFIG_NAME), root);
        configs.set(directory, config);
      }
      return config;
    },
  };
}

export function rootScope(project: Project): Scope {
  const gitIgnores: IgnoreRules[] = [];
  if (project.gitRoot) {
    const prefix = toPosix(project.gitRoot, project.root);
    for (const text of project.gitSettings().excludes) {
      gitIgnores.push({ base: "", prefix, rules: gitRules(project, text) });
    }
  }
  if (project.gitRoot && project.gitRoot !== project.root) {
    // Repository-level .gitignore files above the project root still apply.
    const above: string[] = [];
    for (let dir = dirname(project.root); ; dir = dirname(dir)) {
      above.unshift(dir);
      if (dir === project.gitRoot || dirname(dir) === dir) break;
    }
    for (const dir of above) pushGitIgnore(project, gitIgnores, dir, "", toPosix(dir, project.root));
  }
  return enterDirectory(
    project,
    {
      directory: "",
      config: null,
      rule: null,
      bindings: {},
      configIgnores: [],
      gitIgnores,
      configProblem: null,
    },
    "",
    { rule: null, bindings: {} },
  );
}

/** Works out the rules inside a directory, handing over to a nested config where one applies. */
export function enterDirectory(
  project: Project,
  outer: Scope,
  directory: string,
  match: { rule: DirectoryRule | null; bindings: Bindings },
  names?: ReadonlySet<string>,
): Scope {
  const absolute = joinNative(project.root, directory);
  const has = (name: string) => (names ? names.has(name) : existsSync(joinNative(absolute, name)));
  const scope: Scope = {
    directory,
    config: outer.config,
    rule: match.rule,
    bindings: match.bindings,
    configIgnores: outer.configIgnores,
    gitIgnores: outer.gitIgnores,
    configProblem: null,
  };

  if (has(CONFIG_NAME)) {
    if (match.rule?.constrained && !match.rule.config) {
      scope.configProblem = "not-allowed";
    } else {
      scope.config = project.loadConfigAt(directory);
      scope.rule = scope.config.tree;
      scope.bindings = {};
      if (scope.config.ignore) {
        scope.configIgnores = [
          ...outer.configIgnores,
          { base: directory, prefix: "", rules: scope.config.ignore },
        ];
      }
    }
  } else if (match.rule?.config === "required") {
    scope.configProblem = "missing";
  }

  if (has(".gitignore")) {
    scope.gitIgnores = [...outer.gitIgnores];
    pushGitIgnore(project, scope.gitIgnores, absolute, directory, "");
  }
  return scope;
}

const gitRules = (project: Project, text: string) =>
  ignore({ ignorecase: project.gitSettings().ignoreCase }).add(text);

function pushGitIgnore(
  project: Project,
  target: IgnoreRules[],
  absolute: string,
  base: string,
  prefix: string,
): void {
  let text: string;
  try {
    text = readFileSync(joinNative(absolute, ".gitignore"), "utf8");
  } catch {
    return;
  }
  target.push({ base, prefix, rules: gitRules(project, text) });
}

const ALWAYS_IGNORED = new Set([".git", "node_modules", ".DS_Store"]);

export function isIgnored(scope: Scope, path: string, name: string, kind: Kind): boolean {
  if (ALWAYS_IGNORED.has(name)) return true;
  // The closest file wins, and treelint's own setting wins over .gitignore.
  for (const list of [scope.configIgnores, scope.gitIgnores]) {
    for (let i = list.length - 1; i >= 0; i--) {
      const { base, prefix, rules } = list[i] as IgnoreRules;
      const below = base === "" ? path : path.slice(base.length + 1);
      const local = prefix === "" ? below : `${prefix}/${below}`;
      const result = rules.test(kind === "directory" ? asDirectory(local) : local);
      if (result.ignored) {
        // Ignored directories are never entered, so an ignored parent here was
        // re-included by closer rules, such as "!generated/". That covers its content.
        const directory = parent(local);
        if (directory !== "" && rules.test(asDirectory(directory)).ignored) continue;
        return true;
      }
      if (result.unignored) return false;
    }
  }
  return false;
}

export type Classification =
  { type: "match"; entry: Entry; bindings: Bindings } | { type: "open" } | { type: "unexpected" };

export function classify(scope: Scope, name: string, kind: Kind): Classification {
  const { rule, bindings } = scope;
  if (!rule) return { type: "open" };
  const literal = rule.literals[kind].get(name);
  if (literal) return { type: "match", entry: literal, bindings };
  for (const entry of rule.patterns[kind]) {
    const next = matchPattern(entry.pattern, name, bindings);
    if (next) return { type: "match", entry, bindings: next };
  }
  return { type: rule.open ? "open" : "unexpected" };
}
