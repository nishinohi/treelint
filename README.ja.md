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

treelint は**ディレクトリ構造をルールベースでチェック**するためのリンターです。
雰囲気や慣習、自然言語のような曖昧なルールではなく、設定ファイルでディレクトリ構成を一意にできます。

treelint は AI エージェントによる開発を想定したツールです。treelint があれば自然言語によるルールファイルは必要ありません。ファイルの作成時やタスク終了後の hook で treelint を呼び出すことで、AI エージェントはディレクトリ構成を守って開発を継続できるようになります。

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

![配置ルールに違反したファイルに対し、treelint が移動先を提案する様子](docs/images/path-suggestion.webp)

置き場所を間違えたファイルはエラーとして検出され直し方も表示されます。エージェントはこれらのヒントでディレクトリ構成を修正できます。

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

## クイックスタート

Node.js 22 以降が必要です。

```sh
npm install --save-dev treelint
npx treelint init --skill --hooks
npx treelint check
```

`init`は今あるプロジェクトをもとに設定を作ります。`treelint.jsonc`には現在の`src/`の中身が並ぶので、最初のチェックは通りその後`src/`の直下に増えたものが報告されます。

- `--skill`は[Claude Code の skill](skills/treelint-config/SKILL.md)を`.claude/skills/`に追加します。「このプロジェクトに treelint を設定して」と頼むと、エージェントがコードを調べ設定を書きます。
- `--hooks`は[hook](#claude-code-の-hook)を`.claude/settings.json`に追加します。

Claude Code を使っていない場合はどちらのオプションも付けず、CI で`npx treelint check`を実行してください。

## 特長

<img src="docs/images/suggestion.webp" width="28" height="28" align="absmiddle" alt=""> **直し方が分かるエラー出力**  
すべての違反に本来あるべき形を示し、可能な場合は正しいパスも示します。

<img src="docs/images/speed.webp" width="28" height="28" align="absmiddle" alt=""> **編集のたびに実行できる速さ**  
20,000 ファイルのプロジェクトでも 0.3 秒で終わります。

<img src="docs/images/languages.webp" width="28" height="28" align="absmiddle" alt=""> **言語やフレームワークを問わない**  
純粋なファイルパスのみで検証します。

<img src="docs/images/monorepo.webp" width="28" height="28" align="absmiddle" alt=""> **モノレポに対応**  
パッケージ間でルールを共有でき、パッケージ毎に個別の設定を持つこともできます。

<img src="docs/images/agent.webp" width="28" height="28" align="absmiddle" alt=""> **AI エージェントによる設定ファイル作成**  
エージェントが設定を書くための skill を同梱しています。

<img src="docs/images/dependencies.webp" width="28" height="28" align="absmiddle" alt=""> **追加のインストールは不要**  
実行時の依存パッケージはありません。

## 設定

設定ファイルはディレクトリツリーと同じ形なのでツリーを読むように読めます。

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

- `/`で終わるキーはディレクトリ、それ以外のキーはファイルで 1 つのキーが 1 階層を表します
- value がオブジェクトのディレクトリには、書かれているものだけを置けます
- value が文字列のディレクトリのファイルは検証されず、設定しているテキストをヒントとして表示します
- `tree`の最上位には設定にないものも置けるため、ルートにあるファイルを全て書く必要はありません

すべての項目は[設定リファレンス（英語）](docs/configuration.md)にあります。

### 名前

`{Name:pascal}`に一致したディレクトリ名を子ファイルの`{Name}`で再利用できます。たとえば`UserProfile/`の中では、コンポーネントとテストの名前がどちらも`UserProfile`で始まります。

![左のルールに右の実例が対応する。UserProfile/ の下に UserProfile.tsx と UserProfile.test.tsx が並ぶ](docs/images/name-binding.webp)

| 書き方 | 意味 |
| --- | --- |
| `index.ts`、`[slug]/`、`(group)/` | 完全一致 |
| `{Name:pascal}` | 下の階層で再利用できる pascal 形式の名前。形式は`pascal`、`camel`、`kebab`、`snake`、`constant`、`any` |
| `{Name}` | 再利用できる親ディレクトリの名前 |
| `{Name\|kebab}` | 再利用できる名前を別の形式に変換したもの |
| `*` | 任意の文字列 |
| `{ts,tsx}` | いずれかに一致 |

完全に一致する名前、プレースホルダー、`*`や`any`を含むパターンの順に優先されます。

### ディレクトリの設定

| 設定 | 意味 |
| --- | --- |
| `$description` | ディレクトリに置くものの説明。`tree`と`explain`で表示される |
| `$use` | `rules`のルールを適用する。並べて書いた項目は追加される。ルールは再帰的にも使える |
| `$required` | ディレクトリがある場合に必ず必要なもの |
| `$open` | `true`なら書かれていないものも置ける |
| `$config` | `"allow"`または`"required"`。[モノレポ](#モノレポ)を参照 |

`$postId.tsx`のように、`$`で始まり`.`や`/`を含むキーは通常の名前として扱われます。

### 無視するファイル

`ignore`は`.gitignore`と同じ書き方で、設定ファイルの場所を基準にします。Git が無視するファイルと、`.git`、`node_modules`、`.DS_Store`は、`ignore`に書かなくてもチェックの対象外です。

## コマンド

| コマンド | 用途 |
| --- | --- |
| `treelint check [paths...]` | プロジェクト全体、または指定したパスのみチェック |
| `treelint check --changed` | コミットしていない変更が原因の問題だけを報告 |
| `treelint check --json` | プログラムで処理しやすい形式で出力 |
| `treelint tree [path]` | あるべき構造を表示 |
| `treelint tree --out[=<file>]` | ファイルに書き出す。未指定では PJ のルートの`docs/directory-structure.md` |
| `treelint explain <path>` | パスに適用されるルールを表示。まだないパスでもよく、エージェントがファイルを作る前に確認できる |
| `treelint init [--skill] [--hooks]` | 最初の設定ファイルを作り skill と hook を導入する |

終了コードは、`0`が問題なし、`1`が違反あり、`2`が設定または使い方の誤りです。

## Claude Code の hook

`treelint init --hooks`は次の内容を`.claude/settings.json`に追加します。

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

`npx`や`pnpm exec`を使うと呼び出しのたびに数百ミリ秒かかるため、hook は`node`を直接起動します。

| | PostToolUse | Stop |
| --- | --- | --- |
| チェックの対象 | 新規作成のファイル | 最後のコミット以降の変更すべて |
| 不足ファイル | 報告しない（これから作るところかもしれないため） | 報告する |
| 違反ファイル | エージェントに報告 | エージェントに一度だけ報告。次の Stop hook でも違反が残った場合は終了しユーザーに報告する |

以前からあった違反を理由に hook がエージェントを止めることはありません。サブモジュールの中では Stop hook は外側のリポジトリもチェックします。セッション中にコミットされた変更は Stop hook の対象にならないため、CI でも`treelint check`を実行してください。

## モノレポ

どのパッケージにも専用の`treelint.jsonc`を置けます。最も近い設定が使われ、設定同士は統合されません。

- 親の設定が無い場合は自由に設定可能です
- 親の設定がある場合は親の側で`"$config": "allow"`または`"$config": "required"`と書いて許可する必要があります。エージェントが設定を追加してルールを逃れるのを防ぐためです
- `extends`で別のファイルの`rules`を再利用できます
  - 相対パスのほか、`"@acme/treelint/base.jsonc"`のようなインストール済みパッケージのファイルも指定できます
  - そのファイルの`tree`と`ignore`は引き継がれません
- 親の設定の`ignore`は子の設定にも適用されます

treelint はどのディレクトリからでも実行できます。リポジトリの中で最も外側にある設定を使い、パスは現在のディレクトリからの相対パスで表示します。現在のディレクトリの外にあるパスが含まれるときは、プロジェクトのルートからの相対パスになります。

## 設定例

- [Atomic Design](docs/examples.md#atomic-design)
- [機能ごとの構成（Feature-based）](docs/examples.md#feature-based)
- [Next.js App Router](docs/examples.md#nextjs-app-router)
- [モノレポ](docs/examples.md#monorepo)

## コントリビュート

不具合の報告、アイデア、pull request を歓迎します。treelint であなたのプロジェクトの構造を表現できない場合はぜひ[issue](https://github.com/nishinohi/treelint/issues)でそのツリーを見せてください。pull request は`develop`ブランチ宛てにお願いします。

## ライセンス

[MIT](LICENSE)
