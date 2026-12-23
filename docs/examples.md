<a href="../README.md"><img src="images/logo.svg" alt="treelint" width="72"></a>

# Examples

<a href="../README.md">README</a> · <a href="configuration.md">Configuration reference</a>

Complete configs for common project structures. Each one can be copied from the [`examples/`](../examples) directory and adapted. For the meaning of every setting, see the [configuration reference](configuration.md).

| Example | Suitable for |
| --- | --- |
| [Atomic Design](#atomic-design) | Component libraries, and applications with a shared design system |
| [Feature-based](#feature-based) | Applications that are divided by business feature |
| [Next.js App Router](#nextjs-app-router) | Next.js applications that keep route components next to the route |
| [Monorepo](#monorepo) | Repositories with several applications and packages |

Every section shows the config, the structure that `treelint tree` prints for it, and what treelint says about some paths. All of it is generated or checked by tests.

To use an example:

1. Copy the config to `treelint.jsonc` in the root of your project.
2. Run `treelint check`. Existing projects rarely match completely.
3. Decide for each report whether the file or the config is wrong. To postpone the decision for a directory, replace its object with a string, which accepts any content.

## Atomic Design

Components are divided into atoms, molecules, organisms and templates. Each component has a directory with its name, and the same rule describes all of them.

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

The structure:

```text
./                                      # other content is allowed
└── src/                                # other content is allowed
    └── components/
        ├── atoms/                      # Smallest UI parts, such as buttons and inputs
        │   └── {Name:pascal}/
        │       ├── {Name}.tsx          # required; Component
        │       ├── {Name}.test.tsx     # Tests
        │       ├── {Name}.stories.tsx  # Storybook stories
        │       ├── {Name}.module.css   # Styles
        │       └── index.ts            # required; Public exports
        ├── molecules/                  # Small groups of atoms
        │   └── {Name:pascal}/
        │       ├── {Name}.tsx          # required; Component
        │       ├── {Name}.test.tsx     # Tests
        │       ├── {Name}.stories.tsx  # Storybook stories
        │       ├── {Name}.module.css   # Styles
        │       └── index.ts            # required; Public exports
        ├── organisms/                  # Independent sections of a page
        │   └── {Name:pascal}/
        │       ├── {Name}.tsx          # required; Component
        │       ├── {Name}.test.tsx     # Tests
        │       ├── {Name}.stories.tsx  # Storybook stories
        │       ├── {Name}.module.css   # Styles
        │       └── index.ts            # required; Public exports
        └── templates/                  # Page layouts without data
            └── {Name:pascal}/
                ├── {Name}.tsx          # required; Component
                ├── {Name}.test.tsx     # Tests
                ├── {Name}.stories.tsx  # Storybook stories
                ├── {Name}.module.css   # Styles
                └── index.ts            # required; Public exports
```

Some results:

| Path | Result | Suggested instead |
| --- | --- | --- |
| `src/components/atoms/Button/Button.tsx` | Allowed |  |
| `src/components/molecules/SearchForm/SearchForm.test.tsx` | Allowed |  |
| `src/pages/home.tsx` | Allowed |  |
| `src/components/atoms/button.tsx` | Not allowed | `src/components/atoms/Button/Button.tsx` |
| `src/components/atoms/Button/styles.css` | Not allowed |  |
| `src/components/atoms/Button/Icon.tsx` | Not allowed | `src/components/atoms/Icon/Icon.tsx`, `src/components/molecules/Icon/Icon.tsx`, `src/components/organisms/Icon/Icon.tsx`, `src/components/templates/Icon/Icon.tsx` |
| `src/components/Button.tsx` | Not allowed | `src/components/atoms/Button/Button.tsx`, `src/components/molecules/Button/Button.tsx`, `src/components/organisms/Button/Button.tsx`, `src/components/templates/Button/Button.tsx` |

How it works, and how to adapt it:

- `{Name:pascal}/` captures the name of the component, and `{Name}.tsx` repeats it. `Icon.tsx` in `Button/` is therefore reported.
- `src/` is open, so treelint does not check anything outside `components/`. Remove `"$open": true` when you have listed the other directories.
- treelint cannot know whether a component is an atom or a molecule. The descriptions help an agent to decide, so describe your own criteria there.
- Remove `index.ts` from `$required` if you import components directly.
- For names such as `button/index.js`, use `{name:kebab}/` and list `index.js` instead of `{Name}.tsx`.

## Feature-based

Everything that belongs to a business feature is in one directory. Code for several features is in `shared/`, which has the same internal structure.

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

The structure:

```text
./                                            # other content is allowed
└── src/
    ├── app/                                  # Entry point, routing and providers
    ├── features/                             # One directory per business feature
    │   └── {feature:kebab}/
    │       ├── components/
    │       │   ├── {Name:pascal}.tsx         # Component
    │       │   └── {Name:pascal}.test.tsx    # Tests
    │       ├── hooks/
    │       │   ├── use{Name:pascal}.ts       # React hook
    │       │   └── use{Name:pascal}.test.ts  # Tests
    │       ├── utils/
    │       │   ├── {name:kebab}.ts           # Pure functions
    │       │   └── {name:kebab}.test.ts      # Tests
    │       ├── index.ts                      # required; The only file other features may import
    │       ├── api/
    │       │   └── {name:kebab}.ts           # Requests to the server
    │       └── types.ts                      # Types shared inside the feature
    ├── shared/                               # Code used by several features
    │   ├── components/
    │   │   ├── {Name:pascal}.tsx             # Component
    │   │   └── {Name:pascal}.test.tsx        # Tests
    │   ├── hooks/
    │   │   ├── use{Name:pascal}.ts           # React hook
    │   │   └── use{Name:pascal}.test.ts      # Tests
    │   └── utils/
    │       ├── {name:kebab}.ts               # Pure functions
    │       └── {name:kebab}.test.ts          # Tests
    └── main.tsx                              # Starts the application
```

Some results:

| Path | Result | Suggested instead |
| --- | --- | --- |
| `src/features/user-profile/components/Avatar.tsx` | Allowed |  |
| `src/features/user-profile/index.ts` | Allowed |  |
| `src/shared/hooks/useToggle.ts` | Allowed |  |
| `src/features/UserProfile/index.ts` | Not allowed | `src/features/user-profile/` |
| `src/features/cart/useCart.ts` | Not allowed | `src/features/cart/hooks/useCart.ts`, `src/features/cart/utils/use-cart.ts`, `src/features/cart/api/use-cart.ts` |
| `src/utils/format-date.ts` | Not allowed | `src/shared/utils/` |
| `src/shared/utils/formatDate.ts` | Not allowed | `src/shared/utils/format-date.ts` |

How it works, and how to adapt it:

- The rule `module` describes the structure that features and `shared/` have in common. Features add `api/`, `types.ts` and a required `index.ts`.
- `src/` is closed. A new directory such as `src/utils/` is reported, which stops the second place for the same kind of file.
- A feature needs only `index.ts`. Its other directories are optional.
- treelint checks names, not imports. Use a linter rule for restricted imports to make sure that features import only the `index.ts` of each other.

## Next.js App Router

Routes contain the special files of Next.js, and components that only one route uses are in `_components/` of that route. Next.js does not turn directories that start with an underscore into routes.

```jsonc
{
  "$schema": "./node_modules/treelint/schema.json",
  "rules": {
    "route": {
      "page.tsx": "Page",
      "layout.tsx": "Layout",
      "{loading,error,global-error,not-found,template,default}.tsx": "Special files",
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

The structure:

```text
./                                                            # other content is allowed
└── src/
    ├── app/
    │   ├── page.tsx                                          # Page
    │   ├── layout.tsx                                        # required; Layout
    │   ├── {loading,error,global-error,not-found,template,default}.tsx  # Special files
    │   ├── route.ts                                          # Route handler
    │   ├── actions.ts                                        # Server actions
    │   ├── _components/
    │   │   └── {Name:pascal}.tsx                             # Components used by this route only
    │   ├── */
    │   │   ├── page.tsx                                      # Page
    │   │   ├── layout.tsx                                    # Layout
    │   │   ├── {loading,error,global-error,not-found,template,default}.tsx  # Special files
    │   │   ├── route.ts                                      # Route handler
    │   │   ├── actions.ts                                    # Server actions
    │   │   ├── _components/
    │   │   │   └── {Name:pascal}.tsx                         # Components used by this route only
    │   │   └── */                                            # same content as the parent "route"
    │   ├── globals.css                                       # Global styles
    │   └── favicon.ico                                       # Icon
    ├── components/
    │   └── {Name:pascal}.tsx                                 # Components shared between routes
    └── lib/                                                  # Code that is not tied to React
```

Some results:

| Path | Result | Suggested instead |
| --- | --- | --- |
| `src/app/(shop)/products/[slug]/page.tsx` | Allowed |  |
| `src/app/not-found.tsx` | Allowed |  |
| `src/app/blog/_components/PostCard.tsx` | Allowed |  |
| `src/app/api/posts/route.ts` | Allowed |  |
| `src/app/blog/PostCard.tsx` | Not allowed | `src/app/blog/_components/PostCard.tsx` |
| `src/app/blog/styles.css` | Not allowed |  |
| `src/components/post-card.tsx` | Not allowed | `src/components/PostCard.tsx` |

How it works, and how to adapt it:

- The rule `route` applies itself in `*/`, so routes can be nested to any depth. Brackets, parentheses and `@` need no special treatment.
- `app/` applies the same rule and adds files that exist only there.
- Files next to `page.tsx` are reported, unless Next.js gives them a meaning. This keeps the choice between `_components/` and the shared `components/` explicit.
- Add the metadata files that you use, such as `opengraph-image.tsx` or `sitemap.ts`.
- If your project has no `src/`, move its content to the top level of `tree`.

## Monorepo

The root config describes which applications and packages exist and what each package needs. A package can bring its own config for more detail.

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

The structure:

```text
./                         # other content is allowed
├── apps/                  # Deployable applications
│   └── {app:kebab}/       # has its own treelint.jsonc
└── packages/              # Libraries shared by the applications
    └── {package:kebab}/   # may have its own treelint.jsonc
        ├── package.json   # required; Manifest
        ├── tsconfig.json  # TypeScript settings
        ├── README.md      # Purpose and usage
        ├── src/           # required; Source code
        └── tests/         # Tests

packages/ui/                 # other content is allowed
├── package.json             # required; Manifest
├── tsconfig.json            # TypeScript settings
├── README.md                # Purpose and usage
├── src/                     # required
│   ├── index.ts             # required; Public exports
│   └── {Name:pascal}/
│       ├── {Name}.tsx       # required; Component
│       └── {Name}.test.tsx  # Tests
└── tests/                   # Tests
```

Some results:

| Path | Result | Suggested instead |
| --- | --- | --- |
| `packages/core/src/any/file.ts` | Allowed |  |
| `packages/ui/src/Button/Button.tsx` | Allowed |  |
| `packages/ui/src/index.ts` | Allowed |  |
| `apps/web/package.json` | Allowed |  |
| `packages/Core/package.json` | Not allowed | `packages/core/` |
| `packages/core/lib/index.ts` | Not allowed |  |
| `packages/ui/src/Button.tsx` | Not allowed | `packages/ui/src/Button/Button.tsx` |
| `packages/ui/src/button/Button.tsx` | Not allowed | `packages/ui/src/Button/` |

How it works, and how to adapt it:

- Applications differ from each other, so each one must have its own config (`"$config": "required"`). In this example `apps/web/` does not have one yet: its files are accepted, and `treelint check` reports the missing config.
- Packages share the rule `package`. `packages/ui/` replaces it with its own config, and reuses the rule through `extends`.
- The root config still checks the names in `apps/` and `packages/`.
- If one package differs, list it by name. An exact name wins over `{package:kebab}/`: `"mobile/": "Built by another tool"`.
- Run `treelint check` in the root to check everything, or `treelint check packages/ui` for one package.
