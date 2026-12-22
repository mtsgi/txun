---
id: api/overview
title: API リファレンス概要
description: TxunOS Core 公開 API の選定方針、auto-import と明示 import の使い分け、全 API モジュール一覧を解説します。
section: api
order: 1
keywords:
  - api reference
  - public api
  - auto-import
  - exports
  - "@txun/core"
---

<a id="api-surface"></a>
## 公開 API の選定方針

TxunOS の API リファレンスは、`docs/api-manifest.json` に明示管理された公開 API 対象一覧をもとに、実際の TypeScript 型定義・TSDoc・Vue SFC から自動生成されます。

- npm `exports` に限定せず、アプリ開発者が Nuxt auto-import 経由で利用する Composables・Pinia Stores・公開型・共通 Vue コンポーネント・Intent API・純粋ユーティリティを網羅しています。
- 内部ストレージヘルパーやキュー内部構造など、直接利用を想定しない内部実装は公開対象から除外しています。

> [!NOTE]
> 本リファレンスへの掲載は現時点での開発者向け利用指針であり、将来の破壊的変更を含まない後方互換性を永続的に保証するものではありません。

<a id="import-styles"></a>
## Auto-import と明示インポート

`@txun/core` を `extends` している Nuxt アプリでは、主要 Composables・Pinia Stores・型は Nuxt auto-import で直接利用できます。型定義を厳密に参照したい場合やテスト・純粋モジュールから参照する場合は、`@txun/core` のサブパスエクスポートも利用可能です。

```ts title="明示インポートの例"
import type { IntentRule, IntentUrlCondition } from '@txun/core/intent'
import type { FileRef } from '@txun/core/stores/filesystem'
```

<a id="module-index"></a>
## API モジュール一覧

- [ウィンドウ管理・仮想デスクトップ](./window-manager.md#window-manager-composable) — `useWindowManager`, `useVirtualDesktop`, `useDesktopStore`, `useShortcuts`, ウィンドウ計算ユーティリティ
- [ファイルシステム・OPFS・FileRef](./filesystem.md#fileref-model) — `useFileSystem`, `useFileSystemStore`, `FileRef`, パス・エラーユーティリティ
- [Intent システム](./intent.md#url-patterns) — `useIntent`, `useAppIntent`, `useIntentStore`, `IntentRule`, `IntentUrlCondition`
- [ダイアログ](./dialogs.md#window-dialog) — `useWindowDialog`, `useFileDialog`, ストア・オプション型
- [通知・クリップボード](./notifications-clipboard.md#notifications) — `useDesktopNotification`, `useClipboard`, `useClipboardStore`
- [デバイス・状態保存](./devices-storage.md#desktop-storage) — `useAppStorage`, `resetStorageScope`, `registerStorageStopHook`, `useDeviceStore`, `useCameraStore`, `usePwaInstall`
- [共通コンポーネント](./components.md#desktop-shell) — `DesktopShell`, `DesktopAppWindow`, `DesktopWindowDialog`, `DesktopFileDialog`, `DesktopIntentChooser` 他
- [Browser ランタイム API](./browser-runtime.md#overview) — `window.txun`（`TxunRuntimeApi`, `TxunLocationInfo`, `TxunStorageBridge`, `TxunFilesBridge`）
