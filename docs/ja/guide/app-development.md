---
id: guide/app-development
title: アプリ作成・登録・配布
description: 新規アプリ Layer の作成、registerApp プラグイン、Intent 宣言、npm pack 検証から公開までの手順を解説します。
section: guide
order: 5
keywords:
  - app development
  - registerApp
  - npm pack
  - publish
  - dist-tag
---

<a id="create-layer"></a>
## 1. レイヤーの作成

`layers/<app-name>/` を作成し、ルート `package.json` の `workspaces` と `nuxt.config.ts` の `extends` に登録します。アプリ本体コンポーネントは必ず `app/components/apps/` 直下に配置し、`windowId: string` を props として受け取ります。

<a id="register-app"></a>
## 2. アプリ登録プラグイン

`app/plugins/register-<app>.ts` で `useDesktopStore().registerApp()` を呼び出します。

```ts title="layers/hello-notes/app/plugins/register-hello-notes.ts" sample="register-minimal-app"
export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'hello-notes',
    name: 'Hello Notes',
    nameKey: 'apps.helloNotes.name',
    icon: 'i-lucide-notebook-pen',
    color: 'emerald',
    component: 'AppsHelloNotesApp',
    defaultWidth: 680,
    defaultHeight: 480,
    category: 'utility'
  })
})
```

- `component` は `nuxt.config.ts` の `prefix: 'Apps'` に一致するグローバルコンポーネント名にします。
- `nameKey` には `apps.<appName>.name` 形式の i18n キーを指定します。
- ファイルや URL を受け取りたい場合は `intents` 配列に [`IntentRule`](../api/intent.md#url-patterns) を宣言します。

<a id="layer-nuxt-config"></a>
## 3. `nuxt.config.ts` の設定

```ts title="layers/hello-notes/nuxt.config.ts"
export default defineNuxtConfig({
  $meta: {
    name: 'txunos-hello-notes',
    version: '1.0.0',
    description: 'TxunOS Built-in App Layer - hello-notes'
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

<a id="packaging-and-distribution"></a>
## 4. パッケージ同梱チェックと配布

公開する `@txun/<app>` パッケージには以下を必ず同梱します。

- `package.json`（`files` に `app`, `i18n`, `nuxt.config.ts`、必要に応じ `public` を明記）
- `LICENSE`（MIT）および `README.md`
- `peerDependencies` には `@txun/core`, `@nuxt/ui`, `@nuxtjs/i18n`, `nuxt` のみを記載（非公開ワークスペースへの依存を残さない）

```bash title="公開前ゲート検証"
npm run lint
npm run typecheck
npm run test:unit -- --run
npm run test:nuxt -- --run
npm run pack:workspaces
```

> [!NOTE]
> 既存の公開 npm パッケージバージョンを変更する際は、`package.json` の `version`、`nuxt.config.ts` の `$meta.version`、依存先の `peerDependencies` を同時に更新します。dist-tag は stable が `latest`、pre-release が `next` です。
