import { CASE_PATTERNS, CASES, type Case, convertCase, isTypo, sameWords, splitWords } from "./case.ts";

export type Kind = "file" | "directory";
/** Names captured so far, with the case that each one was captured in. */
export type Bindings = Readonly<Record<string, Binding>>;

export interface Binding {
  value: string;
  case: Case;
}

export type Token =
  | { type: "literal"; value: string }
  | { type: "wildcard" }
  | { type: "choice"; options: string[] }
  /** `{Name:pascal}` accepts any name in that case and binds it for descendants. */
  | { type: "capture"; name: string; case: Case }
  /** `{Name}` or `{Name|kebab}` repeats a name bound by an ancestor directory. */
  | { type: "reference"; name: string; case?: Case };

export interface Pattern {
  /** The key as written in the config, including the trailing slash of a directory. */
  key: string;
  kind: Kind;
  tokens: Token[];
  /** Lower ranks are tried first. 0 means a plain name. */
  rank: 0 | 1 | 2;
  literalLength: number;
}

export class PatternError extends Error {}

const PLACEHOLDER = /^([A-Za-z][A-Za-z0-9_]*)(?:([:|])([a-z]+))?$/;

export function parsePattern(key: string): Pattern {
  const kind: Kind = key.endsWith("/") ? "directory" : "file";
  const source = kind === "directory" ? key.slice(0, -1) : key;
  if (source === "" || source === "." || source === "..") {
    throw new PatternError(`"${key}" is not a valid name`);
  }
  if (source.includes("/")) {
    throw new PatternError(`"${key}" spans several levels; nest one object per directory instead`);
  }

  const tokens: Token[] = [];
  const names = new Set<string>();
  for (const [part] of source.matchAll(/\{[^{}]*\}|\*+|[{}]|[^{}*]+/g)) {
    if (part.startsWith("*")) {
      tokens.push({ type: "wildcard" });
    } else if (part === "{" || part === "}") {
      throw new PatternError(`"${key}" has an unbalanced brace`);
    } else if (part.startsWith("{")) {
      const token = parseBraces(part.slice(1, -1), key);
      if (token.type === "capture") {
        if (names.has(token.name)) {
          throw new PatternError(`"${key}" captures {${token.name}} twice`);
        }
        names.add(token.name);
      }
      tokens.push(token);
    } else {
      tokens.push({ type: "literal", value: part });
    }
  }

  const loose = tokens.some((t) => t.type === "wildcard" || (t.type === "capture" && t.case === "any"));
  return {
    key,
    kind,
    tokens,
    rank: tokens.every((t) => t.type === "literal") ? 0 : loose ? 2 : 1,
    literalLength: tokens.reduce((sum, t) => sum + (t.type === "literal" ? t.value.length : 0), 0),
  };
}

function parseBraces(body: string, key: string): Token {
  if (body.includes(",")) return { type: "choice", options: body.split(",") };
  const match = PLACEHOLDER.exec(body);
  if (!match) {
    throw new PatternError(
      `"${key}" has an invalid placeholder {${body}}; use {Name:pascal}, {Name} or {ts,tsx}`,
    );
  }
  const [, name = "", separator, caseName] = match;
  if (caseName !== undefined && !(CASES as readonly string[]).includes(caseName)) {
    throw new PatternError(`"${key}" uses an unknown case "${caseName}"; use one of ${CASES.join(", ")}`);
  }
  if (separator === ":") return { type: "capture", name, case: caseName as Case };
  return caseName === undefined
    ? { type: "reference", name }
    : { type: "reference", name, case: caseName as Case };
}

const escapeRegExp = (value: string) => value.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

const regexCache = new Map<string, RegExp>();
function regex(source: string): RegExp {
  let compiled = regexCache.get(source);
  if (!compiled) {
    compiled = new RegExp(`^${source}$`, "s");
    regexCache.set(source, compiled);
  }
  return compiled;
}

function referenceValue(token: { name: string; case?: Case }, bindings: Bindings): string | undefined {
  const bound = bindings[token.name];
  return bound && token.case ? convertCase(bound.value, token.case, bound.case) : bound?.value;
}

/** Returns the bindings visible below the matched entry, or null when the name does not match. */
export function matchPattern(pattern: Pattern, name: string, bindings: Bindings): Bindings | null {
  const captures: { name: string; case: Case }[] = [];
  let source = "";
  for (const token of pattern.tokens) {
    switch (token.type) {
      case "literal":
        source += escapeRegExp(token.value);
        break;
      case "wildcard":
        source += ".*";
        break;
      case "choice":
        source += `(?:${token.options.map(escapeRegExp).join("|")})`;
        break;
      case "capture":
        captures.push(token);
        source += `(${CASE_PATTERNS[token.case]})`;
        break;
      case "reference": {
        const value = referenceValue(token, bindings);
        if (value === undefined) return null;
        source += escapeRegExp(value);
      }
    }
  }
  const match = regex(source).exec(name);
  if (!match) return null;
  if (captures.length === 0) return bindings;
  const next: Record<string, Binding> = { ...bindings };
  captures.forEach((capture, i) => {
    next[capture.name] = { value: match[i + 1] ?? "", case: capture.case };
  });
  return next;
}

/** Writes the pattern with known names filled in; unknown parts stay as placeholders. */
export function formatPattern(pattern: Pattern, bindings: Bindings): string {
  const body = pattern.tokens.map((token) => formatToken(token, bindings)).join("");
  return pattern.kind === "directory" ? `${body}/` : body;
}

function formatToken(token: Token, bindings: Bindings): string {
  switch (token.type) {
    case "literal":
      return token.value;
    case "wildcard":
      return "*";
    case "choice":
      return `{${token.options.join(",")}}`;
    case "capture":
      return `{${token.name}:${token.case}}`;
    case "reference":
      return referenceValue(token, bindings) ?? `{${token.name}${token.case ? `|${token.case}` : ""}}`;
  }
}

/**
 * Finds the name the author probably meant: the same words, written the way the
 * pattern wants them. `target` additionally lets references to that one unbound
 * name be inferred, which is how `button.tsx` leads to `Button/Button.tsx`.
 */
export function repairName(
  pattern: Pattern,
  name: string,
  bindings: Bindings,
  target?: { name: string; case: Case },
): { name: string; bindings: Bindings } | null {
  if (pattern.rank === 0) {
    const literal = formatPattern({ ...pattern, kind: "file" }, {});
    return sameWords(literal, name) || isLiteralTypo(literal, name) ? { name: literal, bindings } : null;
  }
  const strict = repairSlots(pattern, name, bindings, target, false);
  if (strict) return strict;
  // `useToggle` is `use-toggle` without the separator, but `user` is not `use-r`.
  const relaxed = repairSlots(pattern, name, bindings, target, true);
  return relaxed && splitWords(relaxed.name).join() === splitWords(name).join() ? relaxed : null;
}

/** `styles.css` for `style.css`. Short names and other extensions are too likely to be intended. */
function isLiteralTypo(literal: string, name: string): boolean {
  const [stem = "", ...extension] = literal.split(".");
  const [otherStem = "", ...otherExtension] = name.split(".");
  return stem.length >= 4 && extension.join() === otherExtension.join() && isTypo(stem, otherStem);
}

function repairSlots(
  pattern: Pattern,
  name: string,
  bindings: Bindings,
  target: { name: string; case: Case } | undefined,
  optionalSeparators: boolean,
): { name: string; bindings: Bindings } | null {
  const slots: Token[] = [];
  let source = "";
  for (const token of pattern.tokens) {
    if (token.type === "wildcard") return null;
    if (token.type === "literal") {
      const literal = escapeRegExp(token.value);
      source += optionalSeparators ? literal.replace(/^[-_]|[-_]$/g, "[-_]?") : literal;
    } else {
      slots.push(token);
      source += token.type === "choice" ? `(${token.options.map(escapeRegExp).join("|")})` : "([^.]+?)";
    }
  }
  const match = new RegExp(`^${source}$`, "is").exec(name);
  if (!match) return null;

  const next: Record<string, Binding> = { ...bindings };
  const values: string[] = [];
  for (const [i, token] of slots.entries()) {
    const actual = match[i + 1] ?? "";
    if (token.type === "capture") {
      const value = convertCase(actual, token.case);
      if (value === "") return null;
      next[token.name] = { value, case: token.case };
      values.push(value);
    } else if (token.type === "reference") {
      if (target?.name === token.name && next[token.name] === undefined) {
        next[token.name] = { value: convertCase(actual, target.case), case: target.case };
      }
      const value = referenceValue(token, next);
      if (!value || !sameWords(value, actual)) return null;
      values.push(value);
    } else {
      values.push(actual);
    }
  }
  let slot = 0;
  const repaired = pattern.tokens
    .map((token) => (token.type === "literal" ? token.value : (values[slot++] ?? "")))
    .join("");
  // The result can still be invalid, e.g. a pascal name cannot start with a digit.
  return matchPattern(pattern, repaired, next) ? { name: repaired, bindings: next } : null;
}
