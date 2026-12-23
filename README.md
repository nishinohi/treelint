# treelint

A fast directory structure linter built for AI coding agents.

Describe your directory structure once, as rules instead of prose. treelint checks it in milliseconds, and tells the agent what is wrong, where the file belongs, and how to find out more.

```text
$ treelint check
treelint: 1 directory structure violation

src/components/atoms/button.tsx
  suggest:  src/components/atoms/Button/Button.tsx
  problem:  this file is not allowed in src/components/atoms/
  expected: {Name:pascal}/

Next:
- Rules for one path: npx treelint explain src/components/atoms/button.tsx
- Expected structure: npx treelint tree src/components/atoms/
- Fix the files: move or rename them and update imports, or add what is missing.
- Do not edit treelint.jsonc or add ignores just to pass. If the structure itself should change, ask the user.
```

- **Any project.** treelint looks at paths only, so it works with every language and file type.
- **Fast.** On an Apple silicon Mac, checking one file takes about 60 ms, most of it Node.js startup. A project with 20,000 files takes about 0.3 s.
- **Start small.** Define one directory, and leave the rest alone.
- **Monorepos.** Packages can have their own config.
- **No runtime dependencies.**

## Quick start

Requires Node.js 22 or later.

```sh
npm install --save-dev treelint
npx treelint init --skill --hooks
npx treelint check
```

`init` creates a `treelint.jsonc` that lists what is in `src/` today, so the first check passes, and new entries directly in `src/` are reported.

- `--skill` installs a [Claude Code skill](skills/treelint-config/SKILL.md) in `.claude/skills/`. An existing copy is kept. Ask the agent to "set up treelint for this project", and it will study the code, agree on the rules with you, and write the config.
- `--hooks` adds the [hooks](#claude-code-hooks) to `.claude/settings.json`.

## Configuration

The config has the same shape as the directory tree. This section covers the most important parts, and the [configuration reference](docs/configuration.md) describes everything.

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

All examples are in [`examples/`](examples).

### Atomic Design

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

### Feature-based

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  "rules": {
    "module": {
      "components/": {
        "{Name:pascal}.tsx": "Component",
        "{Name:pascal}.test.tsx": "Tests"
      },
      "hooks/": {
        "use{Name:pascal}.ts": "React hook",
        "use{Name:pascal}.test.ts": "Tests"
      },
      "utils/": {
        "{name:kebab}.ts": "Pure functions",
        "{name:kebab}.test.ts": "Tests"
      }
    }
  },
  "tree": {
    "src/": {
      "app/": "Entry point, routing and providers",
      "features/": {
        "$description": "One directory per business feature",
        "{feature:kebab}/": {
          "$use": "module",
          "$required": ["index.ts"],
          "index.ts": "The only file other features may import",
          "api/": { "{name:kebab}.ts": "Requests to the server" },
          "types.ts": "Types shared inside the feature"
        }
      },
      "shared/": {
        "$description": "Code used by several features",
        "$use": "module"
      },
      "main.tsx": "Starts the application"
    }
  }
}
```

### Next.js App Router

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  "rules": {
    "route": {
      "page.tsx": "Page",
      "layout.tsx": "Layout",
      "{special:kebab}.tsx": "loading, error, not-found and other special files",
      "route.ts": "Route handler",
      "actions.ts": "Server actions",
      "_components/": { "{Name:pascal}.tsx": "Components used by this route only" },
      // Matches segments, [slug], (group) and @slot.
      "*/": { "$use": "route" }
    }
  },
  "tree": {
    "src/": {
      "app/": {
        "$use": "route",
        "$required": ["layout.tsx"],
        "globals.css": "Global styles",
        "favicon.ico": "Icon"
      },
      "components/": { "{Name:pascal}.tsx": "Components shared between routes" },
      "lib/": "Code that is not tied to React"
    }
  }
}
```

### Monorepo

`treelint.jsonc` in the repository root:

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  "rules": {
    "package": {
      "$required": ["package.json", "src/"],
      "package.json": "Manifest",
      "tsconfig.json": "TypeScript settings",
      "README.md": "Purpose and usage",
      "src/": "Source code",
      "tests/": "Tests"
    }
  },
  "tree": {
    "apps/": {
      "$description": "Deployable applications",
      "{app:kebab}/": { "$config": "required" }
    },
    "packages/": {
      "$description": "Libraries shared by the applications",
      // Used unless the package brings its own treelint.jsonc.
      "{package:kebab}/": { "$use": "package", "$config": "allow" }
    }
  }
}
```

`packages/ui/treelint.jsonc`:

```jsonc
{
  "$schema": "../../node_modules/treelint/schema.json",
  "extends": "../../treelint.jsonc",
  "tree": {
    "$use": "package",
    "src/": {
      "$required": ["index.ts"],
      "index.ts": "Public exports",
      "{Name:pascal}/": {
        "$required": ["{Name}.tsx"],
        "{Name}.tsx": "Component",
        "{Name}.test.tsx": "Tests"
      }
    }
  }
}
```

## Development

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
