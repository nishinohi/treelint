<p align="center">
  <img src="docs/images/hero.webp" alt="treelint: AI-friendly directory linter" width="100%">
</p>

<p align="center">
  <a href="https://github.com/nishinohi/treelint/actions/workflows/ci.yml"><img src="https://github.com/nishinohi/treelint/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22-A3FF00?labelColor=06090D" alt="Node.js 22 or later"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-A3FF00?labelColor=06090D" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#クイックスタート">クイックスタート</a> ·
  <a href="docs/configuration.md">設定リファレンス</a> ·
  <a href="docs/examples.md">設定例</a> ·
  <a href="#claude-code-の-hook">Claude Code の hook</a>
</p>

<p align="center">
  <a href="README.md">English</a> · 日本語
</p>

**ディレクトリ構造を検査する linter です。** どこに何を置くかを書いておくと、違う場所に置かれたファイルを報告し、分かる場合は正しいパスも提案します。

構造は実際のディレクトリと同じ形で一度だけ書きます。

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

以後、置き場所を間違えたファイルはエラーになり、直し方も表示されます。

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

## treelint が必要な理由

ファイルの中のコードをどう書くかは、linter と formatter が解決しました。一方、そのファイルをどこに置くかは、今も個人の記憶とレビューでの指摘、そしてドキュメントの一節に頼っています。

人がすべてのファイルを書いていた頃は、それでも何とかなりました。しかしコーディングエージェントは、レビューが追いつかない速さでファイルを作ります。しかも、チームで培ってきた習慣を知らないまま毎回セッションを始めます。1つだった `utils/` は3つに増え、`UserCard` と `user-card` と `userCard` が並びます。プロンプトでの指示は役に立ちますが、守られる保証はありません。

treelint を使うと、ディレクトリ構造を検査できるようになります。エージェントがファイルを作るたびに hook が動き、何が間違いか、何なら置けるか、どのコマンドでルールを確認できるかを、エージェントがそのまま行動に移せる形で伝えます。間違いはレビューを待たず、エージェントの作業中に直ります。同じ検査をターミナルや CI でも実行できます。

## 特長

- **そのまま直せる報告。** すべての違反に本来あるべき形を示し、導き出せる場合は正しいパスも示します。
- **編集のたびに実行できる速さ。** 1ファイルの検査は約60 ms で、その大半は Node.js の起動時間です。20,000ファイルのプロジェクトでも0.3秒で終わります（Apple シリコンの Mac で測定）。
- **言語もフレームワークも問わない。** 見るのはパスだけで、ファイルの中身は読みません。
- **少しずつ導入できる。** 1つのディレクトリから始められます。設定に書いていない場所については何も報告しません。
- **モノレポに対応。** パッケージ間でルールを共有することも、パッケージごとに設定を持つこともできます。
- **Claude Code と連携。** コマンド1つで、hook と、エージェントと一緒に設定を書くための skill を導入できます。
- **追加のインストールは不要。** 実行時の依存パッケージはありません。

## クイックスタート

Node.js 22 以降が必要です。

```sh
npm install --save-dev treelint
npx treelint init --skill --hooks
npx treelint check
```

`init` は今あるプロジェクトをもとに設定を作ります。`treelint.jsonc` には現在の `src/` の中身が並ぶので、最初の検査は通り、その後 `src/` の直下に増えたものが報告されます。

- `--skill` は [Claude Code の skill](skills/treelint-config/SKILL.md) を `.claude/skills/` に追加します。すでにある場合は上書きしません。「このプロジェクトに treelint を設定して」と頼むと、エージェントがコードを調べ、あなたと相談してルールを決めたうえで設定を書きます。
- `--hooks` は [hook](#claude-code-の-hook) を `.claude/settings.json` に追加します。

Claude Code を使っていない場合は、どちらのオプションも付けず、CI で `npx treelint check` を実行してください。

## 設定

設定ファイルはディレクトリツリーと同じ形なので、ツリーを読むように読めます。ここでは多くのプロジェクトで必要になる内容を説明します。すべての項目は[設定リファレンス（英語）](docs/configuration.md)にあります。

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

- `/` で終わるキーはディレクトリ、それ以外のキーはファイルです。1つのキーが1階層を表します。
- **値がオブジェクトのディレクトリには、書かれているものしか置けません。**
- **値が文字列のディレクトリには、何でも置けます。** 文字列はその説明になります。
- `tree` の最上位には書かれていないものも置けます。プロジェクトのルートにあるファイルをすべて書く必要はありません。

### 名前

| 書き方 | 意味 |
| --- | --- |
| `index.ts`、`[slug]/`、`(group)/` | この名前と完全に一致 |
| `{Name:pascal}` | この形式の任意の名前。下の階層で使えるように記憶する。形式は `pascal`、`camel`、`kebab`、`snake`、`constant`、`any` |
| `{Name}` | 親ディレクトリで記憶した名前 |
| `{Name\|kebab}` | 記憶した名前を別の形式に変換したもの |
| `*` | 任意の文字列 |
| `{ts,tsx}` | このうちのどれか |

完全に一致する名前、プレースホルダー、`*` や `any` を含むパターンの順に優先されます。

### ディレクトリの設定

| 設定 | 意味 |
| --- | --- |
| `$description` | そのディレクトリに置くものの説明。`tree` と `explain` で表示される |
| `$use` | `rules` のルールを適用する。並べて書いた項目は追加される。ルールは再帰的にも使える |
| `$required` | ディレクトリがある場合に必ず必要なもの。置いてよいものとしても自動的に扱われる |
| `$open` | `true` なら書かれていないものも置け、`false` なら置けない |
| `$config` | `"allow"` または `"required"`。[モノレポ](#モノレポ)を参照 |

`$postId.tsx` のように、`$` で始まり `.` や `/` を含むキーは通常の名前として扱われます。

### 無視するファイル

`ignore` は `.gitignore` と同じ書き方で、設定ファイルの場所を基準にします。Git が無視するファイルと、`.git`、`node_modules`、`.DS_Store` は、`ignore` に書かなくても検査の対象外です。Git が無視するディレクトリを中身も含めて検査したい場合は、`"!generated/"` のように否定パターンを使います。

## コマンド

| コマンド | 用途 |
| --- | --- |
| `treelint check [paths...]` | プロジェクト全体、または指定したパスだけを検査する |
| `treelint check --changed` | コミットしていない変更が原因の問題だけを報告する |
| `treelint check --json` | プログラムで処理しやすい形式で出力する |
| `treelint tree [path]` | あるべき構造を表示する |
| `treelint tree --out[=<file>]` | ファイルに書き出す。既定ではプロジェクトのルートの `docs/directory-structure.md` |
| `treelint explain <path>` | パスに適用されるルールを表示する。まだないパスでもよいので、エージェントがファイルを作る前に確認できる |
| `treelint init [--skill] [--hooks]` | 最初の設定ファイルを作り、skill と hook を導入する |

終了コードは、`0` が問題なし、`1` が違反あり、`2` が設定または使い方の誤りです。

## Claude Code の hook

`treelint init --hooks` は次の内容を `.claude/settings.json` に追加します。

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

`npx` や `pnpm exec` を使うと呼び出しのたびに数百ミリ秒かかるため、hook は `node` を直接起動します。

| | PostToolUse | Stop |
| --- | --- | --- |
| 検査の対象 | 作られたばかりのファイル | 最後のコミット以降の変更すべて。シェルコマンドによる変更も含む |
| 足りないファイル | 報告しない。これから作るところかもしれないため | 報告する |
| 違反があったとき | すぐエージェントに伝える | エージェントを一度だけ差し戻す。それでも違反が残った場合は終了を認め、あなたに報告を表示する |

以前からあった違反を理由に、hook がエージェントを止めることはありません。サブモジュールの中では、Stop hook は外側のリポジトリも検査します。セッション中にコミットされた変更は Stop hook の対象にならないため、CI でも `treelint check` を実行してください。

## モノレポ

どのパッケージにも専用の `treelint.jsonc` を置けます。最も近い設定が使われ、設定どうしは統合されません。

- 親の設定が何も定めていない場所には、自由に設定を追加できます。
- 親が中身を定めている場所では、親の側で `"$config": "allow"` または `"$config": "required"` と書いて許可する必要があります。エージェントが設定を追加してルールを逃れるのを防ぐためです。
- `extends` で、別のファイルの `rules` を再利用できます。相対パスのほか、`"@acme/treelint/base.jsonc"` のようなインストール済みパッケージのファイルも指定できます。そのファイルの `tree` と `ignore` は引き継がれません。
- 親の設定の `ignore` は子の設定にも適用されます。

treelint はどのディレクトリからでも実行できます。リポジトリの中で最も外側にある設定を使い、パスは現在のディレクトリからの相対パスで表示します。現在のディレクトリの外にあるパスが含まれるときは、プロジェクトのルートからの相対パスになります。

## 設定例

[設定例のガイド（英語）](docs/examples.md)に、そのままコピーして使える設定があります。それぞれの設定に、できあがる構造と、自分のプロジェクトに合わせるための説明を付けています。

- [Atomic Design](docs/examples.md#atomic-design)
- [機能ごとの構成（Feature-based）](docs/examples.md#feature-based)
- [Next.js App Router](docs/examples.md#nextjs-app-router)
- [モノレポ](docs/examples.md#monorepo)

たとえば、Atomic Design の設定は次のとおりです。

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

## コントリビュート

不具合の報告、アイデア、pull request を歓迎します。treelint であなたのプロジェクトの構造を表現できない場合は、ぜひ [issue](https://github.com/nishinohi/treelint/issues) でそのツリーを見せてください。pull request は `develop` ブランチ宛てにお願いします。コード、コミット、ドキュメントは英語で書いています。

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

Claude Code の Stop hook（[`scripts/stop-hook.ts`](scripts/stop-hook.ts)）が、コミットしていない変更に必要な検査だけを実行します。たとえば、変更が Markdown だけなら textlint だけが動きます。エージェントを差し戻すのは続けて1回までで、それでも残った問題はあなたに報告します。テストは実行しません。

## ライセンス

[MIT](LICENSE)
