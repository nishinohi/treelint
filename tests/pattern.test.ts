import { describe, expect, test } from "vitest";
import { convertCase } from "../src/core/case.ts";
import { formatPattern, matchPattern, PatternError, parsePattern, repairName } from "../src/core/pattern.ts";

const matches = (key: string, name: string, bindings = {}) => matchPattern(parsePattern(key), name, bindings);

test.each([
  ["index.ts", "index.ts", true],
  ["index.ts", "indexats", false],
  ["*.ts", "a.test.ts", true],
  ["*.{ts,tsx}", "a.tsx", true],
  ["*.{ts,tsx}", "a.js", false],
  ["{Name:pascal}.tsx", "Button2.tsx", true],
  ["{Name:pascal}.tsx", "Button.test.tsx", false],
  ["{Name:pascal}/", "button", false],
  ["{name:camel}.ts", "formatDate.ts", true],
  ["{name:kebab}.ts", "format-date.ts", true],
  ["{name:kebab}.ts", "format--date.ts", false],
  ["{name:snake}.py", "format_date.py", true],
  ["{NAME:constant}.md", "READ_ME.md", true],
  ["[slug]/", "[slug]", true],
  ["[slug]/", "s", false],
  ["(shop)/", "(shop)", true],
  ["$postId.tsx", "$postId.tsx", true],
])("%s matches %s: %s", (key, name, expected) => {
  expect(matches(key, name) !== null).toBe(expected);
});

test("captures are repeated by references, optionally in another case", () => {
  const bindings = matches("{Name:pascal}/", "UserCard");
  expect(bindings).toEqual({ Name: { value: "UserCard", case: "pascal" } });
  expect(matches("{Name}.tsx", "UserCard.tsx", bindings ?? {})).not.toBeNull();
  expect(matches("{Name}.tsx", "Other.tsx", bindings ?? {})).toBeNull();
  expect(matches("{Name|kebab}.css", "user-card.css", bindings ?? {})).not.toBeNull();
  expect(formatPattern(parsePattern("{Name|kebab}.css"), bindings ?? {})).toBe("user-card.css");
});

test.each(["", "/", "../", "a/b.ts", "{Name", "{Name:title}", "{a:kebab}-{a:kebab}", "{}"])(
  "rejects %j",
  (key) => {
    expect(() => parsePattern(key)).toThrow(PatternError);
  },
);

test.each([
  ["HTMLParser", "kebab", "html-parser"],
  ["user_card", "pascal", "UserCard"],
  ["user-card", "camel", "userCard"],
  ["UserCard", "snake", "user_card"],
  ["userCard", "constant", "USER_CARD"],
] as const)("converts %s to %s", (value, to, expected) => {
  expect(convertCase(value, to)).toBe(expected);
});

describe("repairName", () => {
  test.each([
    ["{Name:pascal}.tsx", "user-card.tsx", "UserCard.tsx"],
    ["{name:kebab}.ts", "formatDate.ts", "format-date.ts"],
    ["use{Name:pascal}.ts", "usefoo.ts", "useFoo.ts"],
    ["index.ts", "Index.ts", "index.ts"],
    ["{Name:pascal}.tsx", "123.tsx", undefined],
    ["{Name:pascal}.tsx", "notes.md", undefined],
  ])("%s turns %s into %s", (key, name, expected) => {
    expect(repairName(parsePattern(key), name, {})?.name).toBe(expected);
  });
});
