<p align="center">
  <img src="docs/images/hero.webp" alt="treelint: AI-friendly directory linter" width="100%">
</p>

<p align="center">
  <a href="https://github.com/nishinohi/treelint/actions/workflows/ci.yml"><img src="https://github.com/nishinohi/treelint/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22-A3FF00?labelColor=06090D" alt="Node.js 22 or later"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-A3FF00?labelColor=06090D" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/configuration.md">Configuration</a> ·
  <a href="docs/examples.md">Examples</a> ·
  <a href="#claude-code-hooks">Claude Code hooks</a>
</p>

<p align="center">
  English · <a href="README.ja.md">日本語</a>
</p>

**A linter for your directory structure.** Describe where files belong. When one lands in the wrong place, treelint reports it, and suggests the right path whenever it can work one out.

Write the structure down once, in the shape it already has:

```jsonc
// treelint.jsonc
{
  "tree": {
    "src/": {
      "components/": {
        "{Name:pascal}/": {
          "{Name}.tsx": "Component",
          "{Name}.test.tsx": "Tests"
        }
      }
    }
  }
}
```

From then on, a misplaced file is an error with a way forward:

```text
$ npx treelint check
treelint: 1 directory structure violation

src/components/user-profile.tsx
  suggest:  src/components/UserProfile/UserProfile.tsx
  problem:  this file is not allowed in src/components/
  expected: {Name:pascal}/

Next:
- Rules for one path: npx treelint explain src/components/user-profile.tsx
- Expected structure: npx treelint tree src/components/
- Fix the files: move or rename them and update imports, or add what is missing.
- Do not edit treelint.jsonc or add ignores just to pass. If the structure itself should change, ask the user.
```

## Why treelint?

Linters and formatters settled how code looks inside a file. Where the file goes is still a matter of memory, review comments and a paragraph in the docs.

That was manageable when people wrote every file. Coding agents create files far faster than anyone reviews them, and each session starts without the habits your team has built up. One `utils/` becomes three, and `UserCard`, `user-card` and `userCard` end up side by side. Instructions in a prompt help, but nothing enforces them.

treelint makes the structure something you can check. A hook runs after each file an agent creates, and the report is written for the agent to act on: what is wrong, what is allowed, and which command explains the rule. The mistake is corrected while the agent is still working, not in review. The same check runs in your terminal and in CI.

## Features

- **Actionable reports.** Every violation comes with what is expected and, where treelint can work it out, the correct path.
- **Fast enough to run on every edit.** About 60 ms for one file, most of it Node.js startup, and 0.3 s for a project with 20,000 files, measured on an Apple silicon Mac.
- **Any language, any framework.** treelint reads paths, never file contents.
- **Gradual adoption.** Start with a single directory. Whatever you have not described is left alone.
- **Built for monorepos.** Share rules between packages, or give a package a config of its own.
- **Claude Code integration.** One command installs the hooks, and a skill that writes the config with you.
- **Nothing else to install.** No runtime dependencies.

## Quick start

Requires Node.js 22 or later.

```sh
npm install --save-dev treelint
npx treelint init --skill --hooks
npx treelint check
```

`init` starts from the project you have. It creates a `treelint.jsonc` that lists what is in `src/` today, so the first check passes, and anything new directly in `src/` is reported.

- `--skill` installs a [Claude Code skill](skills/treelint-config/SKILL.md) in `.claude/skills/`. An existing copy is kept. Ask the agent to "set up treelint for this project", and it studies the code, agrees on the rules with you, and writes the config.
- `--hooks` adds the [hooks](#claude-code-hooks) to `.claude/settings.json`.

Not using Claude Code? Leave out both options, and run `npx treelint check` in CI.

## Configuration

The config mirrors the directory tree, so you can read it like one. This section covers what most projects need. The [configuration reference](docs/configuration.md) covers everything.

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  "ignore": ["*.snap"],
  "rules": {
    "component": {
      "$required": ["{Name}.tsx", "index.ts"],
      "{Name}.tsx": "Component",
      "{Name}.test.tsx": "Tests",
      "index.ts": "Public exports"
    }
  },
  "tree": {
    "src/": {
      "components/": {
        "$description": "Shared UI",
        "{Name:pascal}/": { "$use": "component" }
      },
      "lib/": "Helpers. Any content is allowed here."
    }
  }
}
```

- A key that ends with `/` is a directory. Any other key is a file. Each key is one level.
- **A directory with an object value accepts only the listed entries.**
- **A directory with a string value accepts anything.** The string describes it.
- The top level of `tree` accepts entries that are not listed, so you do not have to describe every file in the project root.

### Names

| Syntax                            | Meaning                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`, `[slug]/`, `(group)/` | Exactly this name                                                                                                          |
| `{Name:pascal}`                   | Any name in this case, remembered for the directories below. Cases: `pascal`, `camel`, `kebab`, `snake`, `constant`, `any` |
| `{Name}`                          | The name captured by a parent directory                                                                                    |
| `{Name\|kebab}`                   | The captured name, converted to another case                                                                               |
| `*`                               | Any characters                                                                                                             |
| `{ts,tsx}`                        | One of these                                                                                                               |

Exact names are matched first, then placeholders, then patterns with `*` or `any`.

### Directory settings

| Setting        | Meaning                                                                           |
| -------------- | --------------------------------------------------------------------------------- |
| `$description` | What belongs in the directory. Shown by `tree` and `explain`                      |
| `$use`         | Applies a rule from `rules`. Entries next to it are added. Rules can be recursive |
| `$required`    | Entries that must exist when the directory exists. They are allowed automatically |
| `$open`        | `true` also accepts entries that are not listed, `false` rejects them             |
| `$config`      | `"allow"` or `"required"`: see [Monorepos](#monorepos)                            |

Any other key that starts with `$` and contains a `.` or `/`, such as `$postId.tsx`, is a normal name.

### Ignoring files

`ignore` uses `.gitignore` syntax, relative to the config file. Files that Git ignores are skipped already, and so are `.git`, `node_modules` and `.DS_Store`. Use a negated pattern such as `"!generated/"` to check a directory that Git ignores, including its content.

## Commands

| Command                             | Purpose                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `treelint check [paths...]`         | Check the project, or only the given paths                                               |
| `treelint check --changed`          | Report only problems caused by uncommitted changes                                       |
| `treelint check --json`             | Machine-readable output                                                                  |
| `treelint tree [path]`              | Print the expected structure                                                             |
| `treelint tree --out[=<file>]`      | Write it to a file, by default `docs/directory-structure.md` in the project root         |
| `treelint explain <path>`           | Show the rules for a path. It need not exist, so an agent can ask before creating a file |
| `treelint init [--skill] [--hooks]` | Create a starter config, and install the skill and hooks                                 |

Exit codes: `0` OK, `1` violations found, `2` invalid config or usage.

## Claude Code hooks

`treelint init --hooks` adds this to `.claude/settings.json`:

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["${CLAUDE_PROJECT_DIR}/node_modules/treelint/dist/cli.js", "hook", "post-tool-use"]
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["${CLAUDE_PROJECT_DIR}/node_modules/treelint/dist/cli.js", "hook", "stop"]
          }
        ]
      }
    ]
  }
}
```

The hooks start `node` directly, because `npx` and `pnpm exec` add a few hundred milliseconds to every call.

|               | PostToolUse                                                 | Stop                                                                                         |
| ------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Checks        | The file that was just created                              | Everything changed since the last commit, including changes made with shell commands         |
| Missing files | Not reported, because the agent may be about to create them | Reported                                                                                     |
| On violations | Tells the agent immediately                                 | Sends the agent back once. If problems remain after that, it can stop and you see the report |

Violations that existed before do not block the agent. In a submodule, the Stop hook also checks the repository around it. Changes that were committed during the session are not seen by the Stop hook, so also run `treelint check` in CI.

## Monorepos

Every package can have its own `treelint.jsonc`. The closest config decides, and configs are not merged.

- A config can be added anywhere the parent config defines nothing.
- Where the parent does define the content, it must opt in with `"$config": "allow"` or `"$config": "required"`. This way an agent cannot escape the rules by adding a config.
- `extends` reuses the `rules` of another file: a relative path, or a file in an installed package such as `"@acme/treelint/base.jsonc"`. The `tree` and `ignore` of that file are not inherited.
- The `ignore` list of a parent config also applies to nested configs.

You can run treelint from any directory. It uses the outermost config in the repository and prints paths relative to the current directory, or to the project root when some of them are elsewhere.

## Examples

The [examples guide](docs/examples.md) has complete configs that you can copy, each with the resulting structure and notes on adapting it:

- [Atomic Design](docs/examples.md#atomic-design)
- [Feature-based](docs/examples.md#feature-based)
- [Next.js App Router](docs/examples.md#nextjs-app-router)
- [Monorepo](docs/examples.md#monorepo)

For instance, this is Atomic Design:

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  "rules": {
    "component": {
      "$required": ["{Name}.tsx", "index.ts"],
      "{Name}.tsx": "Component",
      "{Name}.test.tsx": "Tests",
      "{Name}.stories.tsx": "Storybook stories",
      "{Name}.module.css": "Styles",
      "index.ts": "Public exports"
    }
  },
  "tree": {
    "src/": {
      "$open": true,
      "components/": {
        "atoms/": {
          "$description": "Smallest UI parts, such as buttons and inputs",
          "{Name:pascal}/": { "$use": "component" }
        },
        "molecules/": {
          "$description": "Small groups of atoms",
          "{Name:pascal}/": { "$use": "component" }
        },
        "organisms/": {
          "$description": "Independent sections of a page",
          "{Name:pascal}/": { "$use": "component" }
        },
        "templates/": {
          "$description": "Page layouts without data",
          "{Name:pascal}/": { "$use": "component" }
        }
      }
    }
  }
}
```

## Contributing

Bug reports, ideas and pull requests are welcome. If treelint cannot describe the structure of your project, please [open an issue](https://github.com/nishinohi/treelint/issues) and show the tree. Pull requests go to the `develop` branch.

```sh
pnpm install
pnpm test            # builds, then runs the tests
pnpm typecheck
pnpm lint            # oxlint
pnpm format          # Prettier
pnpm textlint        # Markdown
pnpm textlint:links  # links in Markdown, including external ones
pnpm knip            # unused files, exports and dependencies
pnpm check:structure # treelint checks itself
```

A Claude Code Stop hook ([`scripts/stop-hook.ts`](scripts/stop-hook.ts)) runs the checks that the uncommitted changes need. For example, only textlint runs when only Markdown files changed. The hook sends the agent back at most once in a row, and then reports what is left to you. It does not run the tests.

## License

[MIT](LICENSE)
