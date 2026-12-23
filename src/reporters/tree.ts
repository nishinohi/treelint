import type { DirectoryRule } from "../config/compile.ts";
import { type Bindings, formatPattern } from "../core/pattern.ts";
import { withoutCaptures } from "../core/suggest.ts";

interface Line {
  text: string;
  note: string;
}

/** Draws the structure described by a rule, like the `tree` command does for real files. */
export function renderTree(
  title: string,
  rule: DirectoryRule | null,
  bindings: Bindings = {},
  maxDepth = Number.POSITIVE_INFINITY,
): string {
  const lines: Line[] = [
    { text: title, note: rule ? noteFor(rule, rule.description, false) : "any content" },
  ];
  if (rule) addChildren(rule, bindings, "", [rule], maxDepth, lines);
  const width = Math.min(60, Math.max(...lines.map((line) => line.text.length)));
  return lines.map(({ text, note }) => (note ? `${text.padEnd(width)}  # ${note}` : text)).join("\n");
}

function addChildren(
  rule: DirectoryRule,
  bindings: Bindings,
  indent: string,
  path: DirectoryRule[],
  depth: number,
  lines: Line[],
): void {
  if (depth <= 0) return;
  const required = new Set(rule.required.map((pattern) => pattern.key));
  rule.entries.forEach(({ pattern, directory, description }, i) => {
    const last = i === rule.entries.length - 1;
    const name = formatPattern(pattern, bindings);
    const text = `${indent}${last ? "└── " : "├── "}${name}`;
    const isRequired = required.has(pattern.key);
    if (!directory) {
      lines.push({ text, note: joinNotes(isRequired && "required", description) });
      return;
    }
    const loops = path.includes(directory);
    const repeated = loops && `same content as the parent "${directory.ruleName ?? name}"`;
    lines.push({ text, note: joinNotes(noteFor(directory, description, isRequired), repeated) });
    if (loops) return;
    const inner = withoutCaptures(bindings, pattern);
    addChildren(
      directory,
      inner,
      `${indent}${last ? "    " : "│   "}`,
      [...path, directory],
      depth - 1,
      lines,
    );
  });
}

function noteFor(rule: DirectoryRule, description: string, required: boolean): string {
  return joinNotes(
    required && "required",
    description,
    rule.config === "required" && "has its own treelint.jsonc",
    rule.config === "allow" && "may have its own treelint.jsonc",
    rule.open && rule.entries.length > 0 && "other content is allowed",
    !rule.open && rule.entries.length === 0 && "must be empty",
  );
}

const joinNotes = (...notes: (string | false)[]) => notes.filter(Boolean).join("; ");
