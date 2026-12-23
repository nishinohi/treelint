---

name: treelint-config
description: Create or change treelint.jsonc, the file that defines the allowed directory structure of a project. Use when the user wants to set up treelint, define or enforce a directory structure, add rules for a new directory or package, or change rules that treelint reports as violated.
---

# Write a treelint config

`treelint.jsonc` describes the directory structure as a tree. `treelint check` compares it with the real files.
Run treelint with the package manager of the project: `npx treelint`, `pnpm exec treelint`, `yarn treelint` or `bunx treelint`.

## Workflow

1. **Look at the project.** List the directories (`git ls-files` is a good source), and read existing documentation such as README, CLAUDE.md or AGENTS.md. Find the conventions the code already follows, and the places where it does not.
2. **Agree on the intent.** Existing files show what is, not what should be. Ask the user about conflicting conventions, and which directories matter most. Skip questions that the code or documentation answers.
3. **Start small.** Run `treelint init` if there is no config. Define the one or two directories where structure matters most. Leave the others as strings, which accept anything.
4. **Check.** Run `treelint check`. For each group of violations, decide whether the rule or the files are wrong. If it is not obvious, ask the user. Never move files or loosen a rule just to get zero violations.
5. **Show the result.** Run `treelint tree` and show it to the user. If they want documentation, run `treelint tree --out`.
6. **Offer the hooks** if they are not installed: `treelint init --hooks` checks the structure while an agent works.

## Reference

This is a summary. For details, read `node_modules/treelint/docs/configuration.md`. For complete configs of common structures, read `node_modules/treelint/docs/examples.md`.

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  "ignore": ["*.snap"], // .gitignore syntax; files ignored by Git are skipped already
  "rules": {
    // reusable directories
    "component": {
      "$required": ["{Name}.tsx"], // must exist
      "{Name}.tsx": "Component", // file: the value is a description
      "{Name}.test.tsx": "Tests"
    }
  },
  "tree": {
    "src/": {
      // object: only the listed entries are allowed
      "components/": {
        "$description": "Shared UI",
        "{Name:pascal}/": { "$use": "component" }
      },
      "lib/": "Helpers" // string: any content is allowed
    }
  }
}
```

Names (a trailing `/` marks a directory; each key is one level):

| Syntax                            | Meaning                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`, `[slug]/`, `(group)/` | Exactly this name                                                                                                          |
| `{Name:pascal}`                   | Any name in this case, remembered for the directories below. Cases: `pascal`, `camel`, `kebab`, `snake`, `constant`, `any` |
| `{Name}`                          | The name captured by a parent directory                                                                                    |
| `{Name\|kebab}`                   | The captured name, converted to another case                                                                               |
| `*`                               | Any characters                                                                                                             |
| `{ts,tsx}`                        | One of these                                                                                                               |

Settings inside a directory:

| Setting        | Meaning                                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$description` | What belongs here. Agents read it, so describe the purpose                                                                                          |
| `$use`         | Apply a rule from `rules`; entries next to it are added                                                                                             |
| `$required`    | Entries that must exist. They are allowed automatically                                                                                             |
| `$open`        | `true` also accepts entries that are not listed. Default: `true` for the top level of `tree` and for directories without entries, otherwise `false` |
| `$config`      | `"allow"` or `"required"`: a `treelint.jsonc` in this directory replaces the rules given here                                                       |

Exact names are matched before placeholders, and placeholders before `*`.

## Monorepos

- Put shared `rules` in the root config, and use them in a package with `"extends": "../../treelint.jsonc"`. Only `rules` are inherited, never `tree`.
- Mark package directories with `"$config": "allow"` in the root config if packages may bring their own config.
- Paths in `tree` and `ignore` are relative to the config that contains them.

## Common mistakes

- `"src/components/": {}` spans two levels. Nest it: `"src/": { "components/": {} }`.
- Listing one file in a directory forbids all others there. Add `"$open": true` if that is not intended.
- `{Name}.tsx` without `{Name:pascal}/` above it is an error. Use `{Name:pascal}.tsx` to accept any name.
- Requiring files in every directory creates noise. Require only what is really always there.
