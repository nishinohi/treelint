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

treelint is a linter that **checks directory structure against rules**.
Instead of vibes, conventions or ambiguous natural language, a config file defines one unambiguous directory layout.

treelint is designed for development with AI agents. With treelint, you do not need a natural-language rule file for your directory structure. Call it from hooks when a file is created and when a task ends, and AI agents keep to the structure as they work.

```jsonc
// treelint.jsonc
{
  "tree": {
    "src/": {
      "components/": {
        "{Name:pascal}/": {
          "{Name}.tsx": "Component",
        }
      }
    }
  }
}
```

![treelint suggests a new location for a file that breaks the placement rules](docs/images/path-suggestion.webp)

A misplaced file is reported as an error, together with how to fix it. Agents can use these hints to correct the structure.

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

## Quick start

Requires Node.js 22 or later.

```sh
npm install --save-dev treelint
npx treelint init --skill --hooks
npx treelint check
```

`init` creates a config from the project you have. `treelint.jsonc` lists what is in `src/` today, so the first check passes, and anything added directly in `src/` after that is reported.

- `--skill` adds a [Claude Code skill](skills/treelint-config/SKILL.md) to `.claude/skills/`. Ask the agent to "set up treelint for this project", and it studies the code and writes the config.
- `--hooks` adds the [hooks](#claude-code-hooks) to `.claude/settings.json`.

Not using Claude Code? Leave out both options, and run `npx treelint check` in CI.

## Features

<img src="docs/images/suggestion.webp" width="28" height="28" align="absmiddle" alt=""> **Errors that show the fix**  
Every violation shows what is expected and, where possible, the correct path.

<img src="docs/images/speed.webp" width="28" height="28" align="absmiddle" alt=""> **Fast enough to run on every edit**  
A project with 20,000 files takes 0.3 seconds.

<img src="docs/images/languages.webp" width="28" height="28" align="absmiddle" alt=""> **Any language, any framework**  
Checks use file paths and nothing else.

<img src="docs/images/monorepo.webp" width="28" height="28" align="absmiddle" alt=""> **Built for monorepos**  
Share rules between packages, or give a package a config of its own.

<img src="docs/images/agent.webp" width="28" height="28" align="absmiddle" alt=""> **Config files written by AI agents**  
A skill that teaches agents to write the config is included.

<img src="docs/images/dependencies.webp" width="28" height="28" align="absmiddle" alt=""> **Nothing else to install**  
No runtime dependencies.

## Configuration

The config has the same shape as the directory tree, so you can read it like one.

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

- A key that ends with `/` is a directory, and any other key is a file. Each key is one level
- A directory with an object value accepts only the listed entries
- Files in a directory with a string value are not checked. The string is shown as a hint
- The top level of `tree` accepts entries that are not listed, so you do not have to describe every file in the project root

The [configuration reference](docs/configuration.md) covers everything.

### Names

A directory name that matches `{Name:pascal}` can be reused as `{Name}` in the files below it. For example, inside `UserProfile/`, the names of the component and its test both start with `UserProfile`.

![A rule on the left and a matching example on the right: UserProfile/ contains UserProfile.tsx and UserProfile.test.tsx](docs/images/name-binding.webp)

| Syntax                            | Meaning                                                                                                                     |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`, `[slug]/`, `(group)/` | Exactly this name                                                                                                           |
| `{Name:pascal}`                   | A name in the given case, reusable in the levels below. Cases: `pascal`, `camel`, `kebab`, `snake`, `constant`, `any`       |
| `{Name}`                          | The reusable name of a parent directory                                                                                     |
| `{Name\|kebab}`                   | The reusable name, converted to another case                                                                                |
| `*`                               | Any characters                                                                                                              |
| `{ts,tsx}`                        | One of these                                                                                                                |

Exact names are matched first, then placeholders, then patterns with `*` or `any`.

### Directory settings

| Setting        | Meaning                                                                           |
| -------------- | --------------------------------------------------------------------------------- |
| `$description` | What belongs in the directory. Shown by `tree` and `explain`                      |
| `$use`         | Applies a rule from `rules`. Entries next to it are added. Rules can be recursive |
| `$required`    | Entries that must exist when the directory exists                                 |
| `$open`        | `true` also accepts entries that are not listed                                   |
| `$config`      | `"allow"` or `"required"`. See [Monorepos](#monorepos)                            |

A key that starts with `$` and contains a `.` or `/`, such as `$postId.tsx`, is treated as a normal name.

### Ignoring files

`ignore` uses `.gitignore` syntax, relative to the config file. Files that Git ignores, `.git`, `node_modules` and `.DS_Store` are never checked, even if `ignore` does not list them.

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

|               | PostToolUse                                                 | Stop                                                                                                           |
| ------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Checks        | The file that was just created                              | Everything changed since the last commit                                                                       |
| Missing files | Not reported, because the agent may be about to create them | Reported                                                                                                       |
| Violations    | Reported to the agent                                       | Reported to the agent once. If violations remain at the next Stop hook, the agent stops and you see the report |

Violations that existed before never make the hooks stop the agent. In a submodule, the Stop hook also checks the repository around it. The Stop hook does not see changes that were committed during the session, so also run `treelint check` in CI.

## Monorepos

Every package can have its own `treelint.jsonc`. The closest config decides, and configs are not merged.

- Where no parent config applies, you can add a config freely
- Where a parent config applies, it must opt in with `"$config": "allow"` or `"$config": "required"`. This keeps an agent from escaping the rules by adding a config
- `extends` reuses the `rules` of another file
  - Use a relative path, or a file in an installed package such as `"@acme/treelint/base.jsonc"`
  - The `tree` and `ignore` of that file are not inherited
- The `ignore` list of a parent config also applies to nested configs

You can run treelint from any directory. It uses the outermost config in the repository and prints paths relative to the current directory, or to the project root when some of them are elsewhere.

## Examples

- [Atomic Design](docs/examples.md#atomic-design)
- [Feature-based](docs/examples.md#feature-based)
- [Next.js App Router](docs/examples.md#nextjs-app-router)
- [Monorepo](docs/examples.md#monorepo)

## Contributing

Bug reports, ideas and pull requests are welcome. If treelint cannot describe the structure of your project, please [open an issue](https://github.com/nishinohi/treelint/issues) and show the tree. Pull requests go to the `develop` branch.

## License

[MIT](LICENSE)
