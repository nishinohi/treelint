<a href="../README.md"><img src="images/logo.svg" alt="treelint" width="72"></a>

# Configuration reference

<a href="../README.md">README</a> · <a href="examples.md">Examples</a>

This page describes everything that `treelint.jsonc` can contain. For an introduction, see the [README](../README.md#configuration). For complete configs, see the [examples](examples.md).

## Contents

- [The file](#the-file)
- [Top-level properties](#top-level-properties)
- [Entries](#entries)
- [Names and patterns](#names-and-patterns)
- [Directory settings](#directory-settings)
- [Open and closed directories](#open-and-closed-directories)
- [Reusing rules](#reusing-rules)
- [Ignored files](#ignored-files)
- [Nested configs](#nested-configs)
- [Recipes](#recipes)
- [Error messages](#error-messages)
- [Limits](#limits)

## The file

The filename is always `treelint.jsonc`. It contains JSON, and comments, trailing commas and a byte order mark are accepted. Unknown properties, unknown settings and duplicate keys are errors, so a typo never disables a rule silently.

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  // Shared UI components have one directory each.
  "rules": {
    "component": {
      "$required": ["{Name}.tsx"],
      "{Name}.tsx": "Component",
      "{Name}.test.tsx": "Tests",
    },
  },
  "tree": {
    "src/": {
      "components/": { "{Name:pascal}/": { "$use": "component" } },
      "lib/": "Helpers",
    },
  },
}
```

treelint looks for the file in the current directory and in every directory above it, up to the root of the Git repository. **The outermost file is the root config.** Files below it are [nested configs](#nested-configs). If there is no file above, treelint searches the repository for nested configs.

## Top-level properties

All properties are optional.

### `$schema`

A string. Path or URL of the JSON schema, which gives you completion and validation in the editor. treelint itself ignores it. The path is relative to the config, so a package in a monorepo may need `"../../node_modules/treelint/schema.json"`.

### `extends`

A string or an array of strings. Files to take `rules` from. See [Sharing rules between files](#sharing-rules-between-files).

### `ignore`

An array of strings. Paths to skip, in `.gitignore` syntax. See [Ignored files](#ignored-files).

### `rules`

An object. Reusable [directory definitions](#directory-settings) by name. A rule has no effect until a directory applies it with [`$use`](#use).

### `tree`

A [directory definition](#directory-settings). It describes the directory that contains the config. Unlike other directories, it accepts entries that are not listed, unless you set `"$open": false`.

## Entries

A directory definition is an object. Each key is a name in that directory, or a [setting](#directory-settings).

| Key | Value | Meaning |
| --- | --- | --- |
| Ends with `/` | String | A directory that accepts any content. The string describes it |
| Ends with `/` | Object | A directory with this definition |
| Anything else | String | A file. The string describes it |

```jsonc
{
  "tree": {
    "src/": {
      "assets/": "Images and fonts",
      "hooks/": { "use{Name:pascal}.ts": "React hook" },
      "main.tsx": "Starts the application"
    }
  }
}
```

- Descriptions are shown by `treelint tree` and `treelint explain`, and agents read them to decide where a file belongs. Use an empty string if the name says enough.
- A key is one level. Write `"src/": { "lib/": "" }` instead of `"src/lib/": ""`.
- Listing an entry allows it. It does not have to exist, unless it is also in [`$required`](#required).
- A symbolic link counts as what it points to. The content of a linked directory is not checked.
- `treelint.jsonc` does not have to be listed in the directory that the config describes.

## Names and patterns

| Syntax | Matches | Example |
| --- | --- | --- |
| Plain text | Exactly this name, case-sensitive | `index.ts`, `[slug]/`, `(group)/`, `$postId.tsx` |
| `{name:case}` | Any name written in this case, and **captures** it | `{Name:pascal}.tsx` |
| `{name}` | The name captured by a parent directory | `{Name}.test.tsx` |
| `{name\|case}` | The captured name, converted to another case | `{Name\|kebab}.css` |
| `{a,b}` | One of the alternatives. They are plain text and can be empty | `*.{ts,tsx}`, `index{,.test}.ts` |
| `*` | Any number of any characters, including none and dots | `*.config.ts` |

All of these can be combined in one name, such as `use-{name:kebab}.{ts,tsx}`. Every other character is plain text: brackets, parentheses, dots and dollar signs have no special meaning.

### Cases

| Case | Accepts | Does not accept |
| --- | --- | --- |
| `pascal` | `Button`, `UserCard2`, `URL` | `button`, `User-Card` |
| `camel` | `button`, `userCard2` | `UserCard`, `user_card` |
| `kebab` | `button`, `user-card-2` | `userCard`, `user--card` |
| `snake` | `button`, `user_card_2` | `user-card`, `UserCard` |
| `constant` | `BUTTON`, `USER_CARD_2` | `user_card`, `USER-CARD` |
| `any` | Every name that is not empty, including dots | |

Only `any` accepts dots. `{Name:pascal}.tsx` does not match `Button.test.tsx`, so tests need an entry of their own.

### Captures

A name captured in a directory can be used in everything below that directory.

```jsonc
{
  "tree": {
    "components/": {
      "{Name:pascal}/": {
        "{Name}.tsx": "UserCard/UserCard.tsx",
        "{Name|kebab}.css": "UserCard/user-card.css",
        "parts/": { "{Name}{Part:pascal}.tsx": "UserCard/parts/UserCardHeader.tsx" }
      }
    }
  }
}
```

- The name of a capture starts with a letter, and can contain letters, digits and underscores.
- `{Name}` without a parent directory that captures it is an error. To accept any name, give it a case: `{Name:pascal}.tsx`.
- A reference works only below the directory that captures the name. It cannot refer to a sibling, or to a capture in the same key.
- If a directory captures a name that is captured already, the new value is used below it.
- Captures do not cross into a nested config.

### Order

If several entries match a name, the most specific one is used. The order in the file does not matter.

1. Plain names
2. Patterns without `*` and `any`
3. Patterns with `*` or `any`

Within a group, the pattern with more plain text comes first. In the following config, `legacy/` accepts anything, although it also matches `{feature:kebab}/`.

```jsonc
{
  "tree": {
    "features/": {
      "{feature:kebab}/": { "index.ts": "Public exports" },
      "legacy/": "Not structured yet"
    }
  }
}
```

## Directory settings

Settings are keys that start with `$` and contain only letters after it. Other names that start with `$`, such as `$postId.tsx` or `$postId/`, are normal entries.

### `$description`

A string. Describes a directory that has an object value. For a string value, the string itself is the description.

### `$use`

A string. Applies a rule from [`rules`](#rules). See [Reusing rules](#reusing-rules).

### `$required`

An array of strings. Entries that must exist, written like keys: a trailing `/` means a directory.

```jsonc
{
  "tree": {
    "packages/": {
      "{package:kebab}/": {
        "$open": true,
        "$required": ["package.json", "src/"]
      }
    }
  }
}
```

- Required entries are allowed automatically. List them as well if you want to describe them.
- The entries are required only if the directory itself exists. Put `"packages/"` in the `$required` of the parent to require the directory.
- A pattern is satisfied by one matching entry. `"{Name:pascal}.tsx"` requires at least one component.
- Each item is one level. To require `src/index.ts`, put `"$required": ["index.ts"]` inside `"src/"`.
- A file that is [ignored](#ignored-files) counts as existing.
- The PostToolUse hook does not report missing entries. `treelint check` and the Stop hook do.

### `$open`

A boolean. `true` also accepts entries that are not listed, and `false` rejects them. The next section explains the default.

### `$config`

Either `"allow"` or `"required"`. Decides whether the directory may have, or must have, its own config. See [Nested configs](#nested-configs).

## Open and closed directories

An open directory accepts entries that are not listed. A closed directory reports them.

| Definition | Default |
| --- | --- |
| The top level of `tree` | Open |
| A string, such as `"lib/": "Helpers"` | Open |
| An object that lists no entries, even if it has `$required` | Open |
| An object that lists at least one entry | **Closed** |

`$open` overrides the default. The setting applies to one directory, not to the directories inside it.

```jsonc
{
  "tree": {
    // Report unknown files in the project root.
    "$open": false,
    "package.json": "",
    "README.md": "",
    "src/": {
      // Accept other files here, but still check components/.
      "$open": true,
      "components/": { "{Name:pascal}.tsx": "" }
    },
    // This directory must stay empty.
    "tmp/": { "$open": false }
  }
}
```

In an open directory, a name that matches no entry is accepted, even if it looks like a misspelled one. `src/Components/` is not reported by this config.

## Reusing rules

### Applying a rule

`$use` copies the settings and entries of a rule into a directory. Settings and entries next to `$use` are added:

- `$required` is combined with the `$required` of the rule.
- Any other setting, or an entry with the same key, replaces the one in the rule. The definitions of a subdirectory are not merged.

```jsonc
{
  "rules": {
    "package": {
      "$required": ["package.json"],
      "package.json": "Manifest",
      "src/": "Source code"
    }
  },
  "tree": {
    "packages/": {
      "{package:kebab}/": { "$use": "package" },
      // One package also has migrations.
      "db/": { "$use": "package", "migrations/": "SQL migrations" }
    }
  }
}
```

A rule can apply another rule. A directory applies one rule at a time. Rules can also be used for `tree` itself.

### Recursive rules

A rule can apply itself in a subdirectory, which describes a structure of any depth.

```jsonc
{
  "rules": {
    "route": {
      "page.tsx": "Page",
      "layout.tsx": "Layout",
      "*/": { "$use": "route" }
    }
  },
  "tree": { "app/": { "$use": "route" } }
}
```

A rule that applies itself directly, without a subdirectory in between, is an error.

### Sharing rules between files

`extends` takes the `rules` of other files.

```jsonc
{
  "extends": ["@acme/treelint-rules/base.jsonc", "../../treelint.jsonc"],
  "tree": { "$use": "package" }
}
```

- A path that starts with `./` or `../` is relative to the config, and a path that starts with `/` is absolute. Anything else is a file in an installed package, found the way Node.js finds modules.
- **Only `rules` are inherited**, not `tree` or `ignore`. You can therefore extend the root config of a monorepo.
- If several files define a rule with the same name, the later file wins, and the rules of the config itself win over all of them. Rules are replaced as a whole.
- The files can use `extends` as well. A loop is an error.
- The name of a shared file does not have to be `treelint.jsonc`.

## Ignored files

Ignored files are not checked, reported or searched. treelint skips:

1. `.git`, `node_modules` and `.DS_Store`, always
2. Everything that matches `ignore` in a config
3. Everything that Git ignores: `.gitignore` files in any directory, `.git/info/exclude`, and the global file from `core.excludesFile`

```jsonc
{
  "ignore": [
    // Anywhere below this config
    "*.snap",
    // Only next to this config
    "/examples/",
    // Check this directory, although Git ignores it
    "!generated/"
  ]
}
```

- Patterns use `.gitignore` syntax and are relative to the config that contains them. They are case-sensitive. The patterns of Git follow the `core.ignorecase` setting of the repository.
- `ignore` wins over the files of Git. The list of a parent config also applies to nested configs, and the closest config wins.
- A negated directory is checked with its content. Other patterns in the ignore file that excluded the directory do not apply inside it either, so add them to `ignore` if you need them.
- A directory that contains only ignored files is not reported. This avoids errors for leftovers such as `old-package/node_modules/`.
- Git ignores a file only as long as it is untracked, but treelint also skips tracked files that match a pattern.

## Nested configs

Any directory can have its own `treelint.jsonc`. It **replaces** the definition of that directory in the parent config, including `$required`. The two are never merged. Its `tree` is relative to the directory, and open by default like every `tree`.

A nested config must not loosen the rules of its parent without permission. Otherwise an agent could escape from a rule by adding a file.

| The parent config | A nested config |
| --- | --- |
| Does not list the directory, or defines nothing about its content | Is accepted |
| Defines the content | Is reported, and has no effect |
| Has `"$config": "allow"` | Is accepted. Without one, the definition in the parent applies |
| Has `"$config": "required"` | Must exist |

"Defines the content" means that the directory lists entries, or has `$required` or `"$open": false`.

```jsonc
{
  "rules": {
    "package": { "$required": ["package.json"], "package.json": "", "src/": "" }
  },
  "tree": {
    "apps/": { "{app:kebab}/": { "$config": "required" } },
    "packages/": { "{package:kebab}/": { "$use": "package", "$config": "allow" } }
  }
}
```

The parent config still checks the name of the directory, and that it exists if it is required.

## Recipes

### Start with one directory

Everything that you do not list is accepted, so a useful config can be very small.

```jsonc
{
  "tree": {
    "src/": {
      "$open": true,
      "components/": { "{Name:pascal}/": { "$required": ["index.ts"] } }
    }
  }
}
```

### Forbid new top-level directories

List what exists in `src/`, with a string for each directory. Anything new is reported, and the existing directories stay free.

```jsonc
{
  "tree": {
    "src/": { "components/": "", "features/": "", "lib/": "", "main.ts": "" }
  }
}
```

### Keep tests in a separate directory

```jsonc
{
  "tree": {
    "src/": {
      "{name:kebab}.ts": "",
      "__tests__/": { "{name:kebab}.test.ts": "" }
    }
  }
}
```

### Allow an exception

An exact name wins over a pattern. The string accepts any content.

```jsonc
{
  "tree": {
    "packages/": {
      "{package:kebab}/": { "$required": ["src/"], "src/": "", "package.json": "" },
      "mobile-app/": "Built by another tool"
    }
  }
}
```

## Error messages

An invalid config is reported with the file and, where possible, the line and column. The exit code is 2.

| Message | Solution |
| --- | --- |
| `unknown property` or `unknown setting` | Check the spelling. Settings belong inside a directory, properties at the top level |
| `duplicate key` | Merge the two entries. JSON would silently keep only the last one |
| `is a file, so its value must be a description string` | Add `/` to the key if it is a directory |
| `spans several levels` | Nest one object for each directory |
| `no parent directory captures it` | Give the placeholder a case, or capture the name in a parent directory |
| `captures {Name} twice` | Use two different names |
| `has an invalid placeholder` or `an unbalanced brace` | Braces are only for placeholders and alternatives |
| `refers to unknown rule` | Define the rule, or add the file that contains it to `extends` |
| `forms a loop` | Remove the rule or file that leads back to itself |
| `cannot resolve "extends"` | Start a relative path with `./`, or install the package |

If the config is valid but the result surprises you, run `treelint explain <path>`. It shows which config and which rules apply. `treelint tree` shows how treelint understands the whole config.

## Limits

- treelint sees names only. It does not read files, so it cannot check imports or exports.
- `{`, `}` and `*` cannot be escaped. Use `*` to match a name that contains them.
- A filename that is only `$` and letters, such as `$value`, is read as a setting. Use a pattern such as `*value`.
- There are no conditions such as "if `a.ts` exists, `a.test.ts` must exist". `$required` depends only on the directory.
- There is no maximum number of entries or levels.
