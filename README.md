# TxunOS

[![Nuxt](https://img.shields.io/badge/Nuxt-4.x-00DC82?logo=nuxt&labelColor=020420)](https://nuxt.com)
[![Nuxt UI](https://img.shields.io/badge/Nuxt%20UI-4.x-00DC82?logo=nuxt&labelColor=020420)](https://ui.nuxt.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**TxunOS** は Nuxt 4 SPA で構築したブラウザデスクトップ環境です。

**@txun/core + 各アプリ独立レイヤー** の構成で、導入ユーザーが必要なアプリだけを選んで `extends` できる設計になっています。

![TxunOS](./public/banner.png)

## 更新前の重要なお知らせ

**更新前に旧版で未保存原稿をドライブに保存してください。** アプリストレージの刷新に伴い、旧版のアプリ設定・履歴・ブックマーク・Files のお気に入り・予定・付箋・ホワイトボード・Text Editor の未保存原稿と復元セッション・Developer Docs の保存文書・アプリキャッシュを一度だけ初期化します。内蔵ドライブと実ファイル、外部マウント登録、OS 共通設定、Intent と既定アプリ、仮想デスクトップは保持されます。

Save drafts to a drive before upgrading. This release resets old app-specific data and caches once, including unsaved drafts. Drive files, mounts and OS preferences are preserved. [日本語](docs/ja/guide/gallery.md) · [English](docs/en/guide/gallery.md)

## 開発者ドキュメント

TxunOS のランチャーから Developer Docs を起動できます。原本は [日本語](docs/ja/guide/getting-started.md) と [English](docs/en/guide/getting-started.md) で閲覧できます。
ドキュメントの追加・検証と Cloudflare Pages の設定は [運用ガイド](docs/ja/guide/testing-ci.md#cloudflare-pages) を参照してください。

## 特徴

- ドラッグ・リサイズ可能なウィンドウ（8 方向スナップゾーン）
- 仮想デスクトップ（Overview / Mission Control / モバイル App Switcher / スワイプジェスチャー）
- OS 全体でカスタマイズ可能なキーボードショートカット（Nuxt UI `defineShortcuts` 連携）
- クリップボード履歴マネージャー・コンテキストメニュー連携
- Nuxt UI ベースのビルトインアプリ群
- 日本語 / 英語 i18n（`@nuxtjs/i18n`）
- ライト / ダークテーマ（Nuxt UI カラーモード）
- IndexedDB への状態保存（設定、デスクトップ、クリップボード等）
- File System Access API による作業ディレクトリ連携（Files / Terminal）
- Nuxt Layers による拡張しやすい構成

---

## パッケージ構成

TxunOS は以下の npm パッケージ単位で利用できます。

| パッケージ | 役割 |
|---|---|
| `@txun/core` | デスクトップシェル、ウィンドウ管理、Pinia ストア、core i18n |
| `@txun/settings` | 設定アプリ |
| `@txun/text-editor` | テキストエディタ |
| `@txun/file-manager` | ファイルマネージャー |
| `@txun/browser` | ブラウザ |
| `@txun/terminal` | ターミナル |
| `@txun/task-manager` | タスクマネージャー |
| `@txun/calculator` | 電卓 |
| `@txun/calendar` | カレンダー |
| `@txun/clock` | 時計 |
| `@txun/camera` | カメラ |
| `@txun/music-player` | ミュージックプレイヤー |
| `@txun/video-player` | ビデオプレイヤー |
| `@txun/whiteboard` | ホワイトボード |
| `@txun/gallery` | 写真と動画のライブラリ |
| `@txun/image-viewer` | 画像ビューア |
| `@txun/sticky-notes` | スティッキーノート |
| `@txun/dev-tools` | 開発者向けツール |
| `@txun/minesweeper` | マインスイーパーゲーム |
| `@txun/screen-time` | スクリーンタイム管理 |
| `@txun/git-viewer` | Git リポジトリビューア |
| `@txun/clipboard` | クリップボード履歴マネージャー |

各アプリレイヤーは `useDesktopStore().registerApp()` を自身のプラグインで実行し、`@txun/core` のストアに動的登録されます。

---

## 利用者向けセットアップ

### 最小構成（例: core + terminal）

```bash
npm install @txun/core @txun/terminal
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: [
    '@txun/core',
    '@txun/terminal'
  ]
})
```

### フル構成（全ビルトインアプリ）

```bash
npm install @txun/core @txun/settings @txun/text-editor @txun/file-manager @txun/browser @txun/terminal @txun/task-manager @txun/calculator @txun/calendar @txun/clock @txun/image-viewer @txun/sticky-notes @txun/camera @txun/music-player @txun/video-player @txun/whiteboard @txun/dev-tools @txun/minesweeper @txun/screen-time @txun/git-viewer @txun/clipboard
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: [
    '@txun/core',
    '@txun/settings',
    '@txun/text-editor',
    '@txun/file-manager',
    '@txun/browser',
    '@txun/terminal',
    '@txun/task-manager',
    '@txun/calculator',
    '@txun/calendar',
    '@txun/clock',
    '@txun/gallery',
    '@txun/image-viewer',
    '@txun/sticky-notes',
    '@txun/camera',
    '@txun/music-player',
    '@txun/video-player',
    '@txun/whiteboard',
    '@txun/dev-tools',
    '@txun/minesweeper',
    '@txun/screen-time',
    '@txun/git-viewer',
    '@txun/clipboard'
  ]
})
```

`@txun/core` は必須です。各アプリは任意追加です。

---

## このリポジトリでの開発

Node.js と npm は `package.json` の `volta` に記載のバージョンを使用します。

```bash
npm ci
npm run dev
```

ブラウザで `http://localhost:3000` を開くと起動します。

### コマンド一覧

| コマンド | 説明 |
|---|---|
| `npm run dev` | 開発サーバー起動 |
| `npm run build` | プロダクションビルド |
| `npm run preview` | ビルド結果のプレビュー |
| `npm run typecheck` | TypeScript 型チェック |
| `npm run lint` | ESLint |
| `npm run test:unit` | ユニットテスト |
| `npm run test:nuxt` | Nuxt 統合テスト |
| `npm run test:coverage` | カバレッジ生成 |
| `npm run pack:workspaces` | 各 workspace の npm pack dry-run |
| `npm run publish:workspaces` | dist-tag 戦略に従って各 workspace を npm publish |
| `npm run publish:workspaces:dry-run` | publish を dry-run で実行 |

### npm publish 手順（タグ戦略）

`npm run pack:workspaces` の結果を公開前ゲートとして扱い、各パッケージで次を確認します。

- `LICENSE` が同梱されている
- `README.md` が同梱されている
- `app/`, `i18n/`, `nuxt.config.ts`, `package.json` が同梱されている

#### dist-tag 戦略

| 条件 | 付与する dist-tag |
|---|---|
| stable 版（例: `1.2.0`） | `latest` |
| pre-release 版（例: `1.2.0-beta.1`） | `next` |
| 手動指定（canary / rc など） | `workflow_dispatch` の `dist_tag` 入力値 |

#### ローカル手順

```bash
# 1) 検証
npm run lint
npm run typecheck
npm run test:unit -- --run
npm run test:nuxt -- --run
npm run pack:workspaces

# 2) publish（stable 例）
NPM_DIST_TAG=latest npm run publish:workspaces

# 3) publish（pre-release 例）
NPM_DIST_TAG=next npm run publish:workspaces
```

#### CI 自動 publish

- ワークフロー: `.github/workflows/publish.yml`
- トリガー:
  - Git タグ push（`v*`）
  - 手動実行（`workflow_dispatch`）
- 必須シークレット: `NPM_TOKEN`（npm automation token）
- 実行順:
  - `lint` → `typecheck` → `test:unit` → `test:nuxt` → `pack:workspaces` → publish
  - publish は `@txun/core` → 各アプリの順序で処理

---

## リポジトリ構成

```text
txunos/
├── app/
├── layers/
│   ├── core/
│   ├── browser/
│   ├── calculator/
│   ├── calendar/
│   ├── camera/
│   ├── clipboard/
│   ├── clock/
│   ├── dev-tools/
│   ├── file-manager/
│   ├── git-viewer/
│   ├── gallery/
│   ├── image-viewer/
│   ├── minesweeper/
│   ├── music-player/
│   ├── screen-time/
│   ├── settings/
│   ├── sticky-notes/
│   ├── task-manager/
│   ├── terminal/
│   ├── text-editor/
│   ├── video-player/
│   └── whiteboard/
└── test/
```

各レイヤーは `app/` を srcDir とする Nuxt 4 Layer です。

---

## アーキテクチャ概要

### 状態管理（Pinia）

`layers/core/app/stores/desktop.ts` がデスクトップ全体の単一ソースです。

| 状態 | 型 | 説明 |
|---|---|---|
| `windows` | `WindowState[]` | 開いているウィンドウ |
| `virtualDesktops` | `VirtualDesktop[]` | 仮想デスクトップ一覧 |
| `apps` | `AppMeta[]` | 登録済みアプリ |
| `shortcuts` | `Record<string, string>` | カスタマイズされたキーボードショートカット |
| `theme` | `'light' \| 'dark'` | テーマ |
| `locale` | `'ja' \| 'en'` | 言語 |

### 主要コンポーザブル

| コンポーザブル | 役割 |
|---|---|
| `useWindowManager` | ウィンドウ操作 + `setTheme` / `setLocale` 同期 |
| `useVirtualDesktop` | 仮想デスクトップ操作・Overview 開閉制御 |
| `useShortcuts` | OS ショートカット管理・キーマッピング |
| `useClipboardStore` | クリップボード履歴の保持・コピー/ペースト・ネイティブ連携 |
| `useDesktopStorage` | OS 共通状態の保存・復元 |
| `useAppStorage` | アプリ別の IndexedDB・OPFS |
| `useThumbnail` | 共通の縮小画像・動画フレーム |
| `useFileSystem` | File System Access API のマウント管理と共通ファイル操作 |

### レスポンシブ & UI 設計方針

- **Nuxt UI コンポーネントの標準採用**:
  - `UButton`, `UInput`, `USwitch`, `UPopover`, `UKbd`, `UTabs`, `UDropdownMenu`, `UContextMenu` などの Nuxt UI コンポーネントおよび Lucide アイコン（`i-lucide-*`）を標準利用します。
- **コンテナクエリによるウィンドウ幅適応**:
  - OS 側（`AppWindow.vue`）の `.window-content` に `container-type: inline-size;` が標準で設定されているため、各アプリは `@container (max-width: 520px)` 等のコンテナクエリを用いて、ユーザーによるウィンドウリサイズに自動追従するレスポンシブ UI を実装できます。
- **OS シェルとメディアクエリ**:
  - タスクバーや Mission Control / Overview などの OS シェルは、画面全体の解像度に応じて `@media (max-width: 640px)` でモバイルレイアウト（iOS/Android 風スワイプスイッチャー）へ切り替わります。

### File System API 導線

- `Settings > File System` で作業ディレクトリを追加
- 追加したディレクトリは `Files` と `Terminal` で共通利用
- マウントハンドルは IndexedDB（structured clone）で復元
- 非対応ブラウザでは機能を無効化して案内表示

### ウィンドウ管理ユーティリティ

`layers/core/app/utils/window-manager.ts` は純粋関数のみで構成され、ユニットテスト対象です。

| 関数 | 説明 |
|---|---|
| `detectSnapZone` | スナップゾーン検出 |
| `applySnapZone` | スナップ適用後の境界計算 |
| `clampPosition` | 画面内に収める補正 |
| `cascadePosition` | 新規ウィンドウ初期配置 |

### i18n の分割方針

- core のキー: `core.desktop.*`
- アプリのキー: `apps.<appName>.*`
- 各アプリレイヤーは自身の `i18n/locales/` に必要なキーのみ保持

`@nuxtjs/i18n` により、`extends` したレイヤーのロケールは自動マージされます。

---

## TxunOS アプリ開発ガイド

以下は `@txun/my-app` のような独自アプリレイヤーを作る最小構成です。

### 1. レイヤー構成

```text
my-txun-app/
├── package.json
├── LICENSE
├── nuxt.config.ts
├── i18n/
│   └── locales/
│       ├── ja.json
│       └── en.json
└── app/
    ├── components/apps/
    │   └── MyApp.vue
    └── plugins/
        └── register-my-app.ts
```

### 2. アプリコンポーネント

```vue
<script setup lang="ts">
defineProps<{ windowId: string }>()
</script>

<template>
  <div class="my-app">
    <div class="toolbar">
      <UInput
        icon="i-lucide-search"
        placeholder="検索..."
        size="sm"
      />
      <UButton
        icon="i-lucide-plus"
        label="新規作成"
        color="primary"
        size="sm"
      />
    </div>
    <div class="body">
      <p>My App Content</p>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.my-app {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 1rem;
  gap: 1rem;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  /* OS 側の .window-content が container-type を提供するため、直接コンテナクエリを利用可能 */
  @container (max-width: 480px) {
    flex-direction: column;
    align-items: stretch;
  }
}

.body {
  flex: 1;
  overflow: auto;
}
</style>
```

### 3. 登録プラグイン

```ts
export default defineNuxtPlugin(() => {
  useDesktopStore().registerApp({
    id: 'my-app',
    name: 'My App',
    nameKey: 'apps.myApp.name',
    icon: 'i-lucide-star',
    component: 'AppsMyApp',
    defaultWidth: 640,
    defaultHeight: 480,
    category: 'utility'
  })
})
```

### 4. i18n

```json
{
  "apps": {
    "myApp": {
      "name": "My App"
    }
  }
}
```

### 5. nuxt.config.ts

```ts
export default defineNuxtConfig({
  $meta: {
    name: 'txunos-my-app',
    version: '1.0.0',
    description: 'TxunOS app layer - my-app'
  },
  components: [
    {
      path: './components/apps',
      global: true,
      prefix: 'Apps'
    }
  ],
  i18n: {
    locales: [
      { code: 'ja', file: 'ja.json', name: '日本語' },
      { code: 'en', file: 'en.json', name: 'English' }
    ]
  }
})
```

### 6. package.json（例）

```json
{
  "name": "@txun/my-app",
  "version": "1.0.0",
  "type": "module",
  "files": ["app", "i18n", "nuxt.config.ts"],
  "peerDependencies": {
    "@txun/core": "^1.0.0",
    "nuxt": "^4.4.2"
  },
  "publishConfig": {
    "access": "public"
  }
}
```

### 7. 利用側で extends

```ts
export default defineNuxtConfig({
  extends: ['@txun/core', '@txun/my-app']
})
```

---

## 既存構成からの変更点

- 旧 `layers/apps`（一括レイヤー）は廃止
- 各アプリが独立レイヤーとして分離
- ルートは npm workspaces で複数パッケージを管理
- 各パッケージは `LICENSE`（MIT）を個別同梱

---

## ライセンス

[MIT](./LICENSE)
