import { expect, test } from "vitest";
import { parseChanges, planChecks } from "../scripts/checks.ts";

const plan = (status: string[]) =>
  planChecks(parseChanges(status.map((entry) => `${entry}\0`).join(""))).map(
    ({ name }) => name.split(" ")[0],
  );
const ALL = ["oxlint", "prettier", "typecheck", "knip"];

test.each([
  ["nothing", [], []],
  ["Markdown only", [" M README.md", "?? docs/a.md"], ["textlint"]],
  ["deleted Markdown", [" D README.md"], []],
  ["edited code", [" M src/core/check.ts"], ALL],
  ["new code and Markdown", ["?? src/core/new.ts", " M README.md"], ["textlint", ...ALL, "treelint"]],
  ["deleted code", ["D  src/core/case.ts"], ["typecheck", "knip", "treelint"]],
  ["renamed code", ["R  src/b.ts", "src/a.ts"], [...ALL, "treelint"]],
  ["workflow", [" M .github/workflows/ci.yml"], ["prettier"]],
  ["structure rules", [" M treelint.jsonc"], ["prettier", "treelint"]],
  ["dependencies", [" M package.json"], ["prettier", "typecheck", "knip"]],
  ["textlint settings", [" M .textlintrc.json"], ["textlint", "prettier"]],
])("runs only the needed checks: %s", (_, status, expected) => {
  expect(plan(status)).toEqual(expected);
});

test("passes only existing files, or everything when the settings changed", () => {
  const argsOf = (status: string) => planChecks(parseChanges(status)).find((c) => c.name === "oxlint")?.args;
  expect(argsOf(" M a b.ts\0 D gone.ts\0 M x.json\0")?.slice(2)).toEqual(["a b.ts"]);
  expect(argsOf(" M a.ts\0 M .oxlintrc.json\0")?.slice(2)).toEqual(["."]);
});
