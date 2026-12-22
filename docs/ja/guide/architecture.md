---
id: guide/architecture
title: アーキテクチャ
description: Core シェル、Pinia 単一状態ソース、OPFS ファイルシステム、Intent ブローカー、Service Worker とオフラインキャッシュ分離の全体構造を解説します。
section: guide
order: 4
keywords:
  - architecture
  - pinia
  - opfs
  - intent
  - service worker
  - offline
---

<a id="core-shell"></a>
## デスクトップシェルとウィンドウ管理

TxunOS の画面ルートは [`DesktopShell`](../api/components.md#desktop-shell) です。各アプリ Layer はプラグインで `useDesktopStore().registerApp()` を呼び出し、グローバルコンポーネント名（`Apps*`）を登録します。ウィンドウが開かれると [`DesktopAppWindow`](../api/components.md#app-window) が `<component :is="app.component" :window-id="win.id" />` を動的にマウントします。

- 状態管理の単一ソースは [`useDesktopStore`](../api/window-manager.md#desktop-store) です。
- 副作用（Nuxt UI カラーモード同期、`useI18n` ロケール同期）は [`useWindowManager`](../api/window-manager.md#window-manager-composable) に集約します。
- `@pinia/nuxt` 0.11 系と 1 系の双方で同じ auto-import 名を保つため、`layers/core/app/composables/stores.ts` からストアを re-export し、ルート `nuxt.config.ts` で `pinia.storesDirs: []` を指定しています。

<a id="filesystem-and-storage"></a>
## ファイルシステム（OPFS）と状態永続化

TxunOS は用途に応じて 2 系統の永続化基盤を使い分けます。

1. **OS デスクトップ状態**: [`useDesktopStorage`](../api/devices-storage.md#desktop-storage)（IndexedDB `txunos` / `desktop` ストア）
2. **ユーザーファイル・外部フォルダ**: [`useFileSystem`](../api/filesystem.md#fileref-model)（OPFS 内蔵ドライブ + File System Access API 外部マウント）。すべてのファイル操作は `{ mountId, path }` の `FileRef` で明示指定し、Web Locks により競合を防ぎます。

<a id="intent-broker"></a>
## Intent ブローカーと URL パターン配送

アプリ間の疎結合な連携は [Intent システム](../api/intent.md#url-patterns) が担います。

- 送信側は `useIntent(windowId).dispatchIntent({ action, items })` を呼び出します。
- `layers/core/app/utils/intent.ts` の純粋関数群が具体性（ファイル名 > 拡張子 / URL パス > URL ホスト > URL スキーム / MIME > 種別一般）と優先度から候補を解決します。
- 受信側は [`useAppIntent`](../api/intent.md#receiving-intents) でウィンドウ単位の FIFO キューにアタッチし、ウィンドウ終了時に自動発火する `AbortSignal` で非同期処理を安全に中断します。

<a id="offline-and-sw"></a>
## Service Worker と Developer Docs オフライン分離

OS 本体（`public/sw.js`）は登録スコープ単位のキャッシュ（`txunos:<encodedScope>:v2`）でアプリシェルと `/_nuxt/` 資産を保持します。Developer Docs は拡張子なしの URL からデータを取得し、サイズと SHA-256 を検証した日英一式を、専用 OPFS に保存し、ベースパスごとの参照を IndexedDB で切り替えます。

> [!IMPORTANT]
> オフライン準備完了表示は、全ドキュメントデータの一括保存に加えて、Service Worker の有効性およびオフライン再起動に必要なアプリシェル HTML・JS/CSS 資産のキャッシュ保存を確認できた場合にのみ有効化されます。Service Worker のない単独 Layer ホストではオンライン閲覧モードとして動作し、誤ってオフライン準備完了とは表示しません。

アプリ別の状態とキャッシュは [useAppStorage](./gallery.md#contract) で分離します。ローカル Web サイトの二重隔離サンドボックス配信と独立 Web アプリ登録については [ローカル Web 開発](./local-web-development.md#overview) および [Web アプリの登録と実行](./web-apps.md#overview) を参照してください。
