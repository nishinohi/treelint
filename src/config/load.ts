import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import ignore, { type Ignore } from "ignore";
import { toPosix } from "../core/paths.ts";
import { compileTree, type DirectoryRule } from "./compile.ts";
import { ConfigError } from "./errors.ts";
import { type RawDirectory, readRawConfig } from "./raw.ts";

export interface LoadedConfig {
  file: string;
  /** Path used in messages, relative to the project root. */
  display: string;
  tree: DirectoryRule;
  ignore: Ignore | null;
}

export function loadConfig(file: string, projectRoot: string): LoadedConfig {
  const display = toPosix(projectRoot, file);
  const raw = readRawConfig(file, display);
  const rules = { ...inheritedRules(raw.extends, file, projectRoot, [file]), ...raw.rules };
  return {
    file,
    display,
    tree: compileTree(raw.tree ?? {}, rules, display),
    ignore: raw.ignore?.length ? ignore({ ignorecase: false }).add(raw.ignore) : null,
  };
}

/** Only `rules` are inherited: a tree or ignore list is meaningful at one location only. */
function inheritedRules(
  sources: string | string[] | undefined,
  from: string,
  projectRoot: string,
  chain: string[],
): Record<string, RawDirectory> {
  const rules: Record<string, RawDirectory> = {};
  for (const source of [sources ?? []].flat()) {
    const file = resolveSource(source, from, projectRoot);
    if (chain.includes(file)) {
      const loop = [...chain, file].map((item) => toPosix(projectRoot, item)).join(" -> ");
      throw new ConfigError(`${toPosix(projectRoot, from)}: "extends" forms a loop: ${loop}`);
    }
    const raw = readRawConfig(file, toPosix(projectRoot, file));
    Object.assign(rules, inheritedRules(raw.extends, file, projectRoot, [...chain, file]), raw.rules);
  }
  return rules;
}

function resolveSource(source: string, from: string, projectRoot: string): string {
  if (/^\.{0,2}\//.test(source)) return resolve(dirname(from), source);
  try {
    return createRequire(from).resolve(source);
  } catch {
    throw new ConfigError(
      `${toPosix(projectRoot, from)}: cannot resolve "extends": "${source}"; ` +
        `use a relative path starting with "./" or an installed package file`,
    );
  }
}
