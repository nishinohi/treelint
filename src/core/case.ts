export const CASES = ["pascal", "camel", "kebab", "snake", "constant", "any"] as const;
export type Case = (typeof CASES)[number];

/** Regular expression source for a name written in each case. */
export const CASE_PATTERNS: Record<Case, string> = {
  pascal: "[A-Z][A-Za-z0-9]*",
  camel: "[a-z][A-Za-z0-9]*",
  kebab: "[a-z0-9]+(?:-[a-z0-9]+)*",
  snake: "[a-z0-9]+(?:_[a-z0-9]+)*",
  constant: "[A-Z0-9]+(?:_[A-Z0-9]+)*",
  any: ".+",
};

export function splitWords(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** `from` is the case the value was written in. It tells the constant `MAX` from the pascal name `URL`. */
export function convertCase(value: string, to: Case, from: Case = "any"): string {
  if (from === "constant" && to !== "constant" && to !== "any") {
    return convertCase(value.toLowerCase().replaceAll("_", "-"), to);
  }
  if (to === "any" || new RegExp(`^${CASE_PATTERNS[to]}$`).test(value)) return value;
  const words = splitWords(value);
  switch (to) {
    case "pascal":
      return words.map(capitalize).join("");
    case "camel":
      return words.map((word, i) => (i === 0 ? word : capitalize(word))).join("");
    case "kebab":
      return words.join("-");
    case "snake":
      return words.join("_");
    case "constant":
      return words.join("_").toUpperCase();
  }
}

const normalize = (value: string) => value.replace(/[-_\s]/g, "").toLowerCase();

/** True when the names differ by one inserted, removed or replaced character. */
export function isTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  return (
    a.slice(start + 1) === b.slice(start + 1) ||
    a.slice(start) === b.slice(start + 1) ||
    a.slice(start + 1) === b.slice(start)
  );
}

/** True when two names differ only by letter case and separators. */
export function sameWords(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}
