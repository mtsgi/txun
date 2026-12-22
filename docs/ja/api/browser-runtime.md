---
id: api/browser-runtime
title: Browser ランタイム API
description: ローカル Web サイトのサンドボックス内に公開される window.txun（location・storage・files）の型定義、非同期ライフサイクル、権限挙動、セキュリティモデルを解説します。
section: api
order: 8
apiGroup: browser-runtime
keywords:
  - window.txun
  - TxunRuntimeApi
  - TxunLocationInfo
  - TxunStorageBridge
  - TxunFilesBridge
  - MessageChannel
  - sandbox
---

<a id="overview"></a>
## `window.txun` の構成と前提

ローカル Web サイトが TxunOS Browser（または独立ローカル Web アプリ）で実行され、かつサイト権限で JavaScript 実行が許可されている場合、二重隔離サンドボックス内のグローバルオブジェクトに読み取り専用の `window.txun`（`TxunRuntimeApi`）が公開されます。

- 外部 Web サイト（`http://` / `https://`）には公開されません。
- JavaScript 実行権限が無効化されたローカルサイトでは信頼済みブートストラップ自体を注入せず `script-src 'none'` で動作するため、`window.txun` も存在しません。
- 単一 HTML フォールバックモード（[`IsolatedHtmlPreview`](./components.md#isolated-html-preview)）でも `window.txun` は提供されません。利用前に必ず `if (window.txun)` で存在確認してください。

<a id="location-and-lifecycle"></a>
## `window.txun.location` とセッションライフサイクル

`window.txun.location`（`TxunLocationInfo`）は、opaque origin（`window.location.origin === "null"`）内で動作するローカルサイトへ現在の仮想パスと正規化サイト識別子を安全に提供します。

- `virtualUrl`: `txun://local/...` 形式の仮想 URL。
- `pathname` / `search` / `hash` / `href`: サイトルート基準の正規化パス・クエリ・ハッシュ。SPA の `history.pushState` / `replaceState` 呼び出しにも同期します。
- `siteId`: 正規化した `local:<mountId>:<rootPath>`。

すべての非同期ブリッジ呼び出し（`storage` / `files` / ローカル `fetch`）は、専用の `MessageChannel` ポート経由で信頼済みの親側ブリッジへ送信されます。親側は**要求受付時**と**非同期処理完了後の副作用確定・結果返却直前**の二段階で以下を検証します。

1. `sessionId` が現在有効な配信セッションと一致すること
2. 権限世代（`generation`）が最新のサイト権限世代と一致すること
3. 対象サイトまたは Browser 全体のデータ削除ゲート（`resetting`）が進行中でないこと

タブ終了、アンマウント、休止、ルート変更、サイト権限変更、サイトデータ削除が発生するとセッションと権限世代が即座に無効化されます。各非同期ページ読み込みは独立したセッション・ブリッジ所有権を持つため、古い読み込みが後から完了または失敗しても新しい読み込みのセッションや画面・エラー状態を破壊せず、進行中または遅延到着した古い要求は `SecurityError` または `AbortError` で拒否されます。

<a id="storage-bridge"></a>
## `window.txun.storage`（サイト単位の永続データ）

`TxunStorageBridge` は、Core の [`useAppStorage`](./devices-storage.md#desktop-storage) をサイト別名前空間（`browser-site:<siteHash>`）として再利用する非同期キーバリュー API です。

- 標準の `window.localStorage` / `window.indexedDB` は opaque origin 隔離により利用不可または非共有となるため、ローカルサイトのデータ永続化には `window.txun.storage` を使用します。標準 Storage API との完全互換は保証しません。
- **容量・キー数上限**:
  - 1 キーあたりの値サイズ上限: **2 MiB**（UTF-8 バイト長）
  - 1 サイトあたりの合計容量上限: **16 MiB**（保存済み全キーの UTF-8 値バイト長合計）
  - 1 サイトあたりの最大キー数: **1,000 件**
- **更新時の容量判定と原子的排他**: 既存キーを更新するときは変更前の値サイズを差し引いて合計容量を判定します。容量確認と書き込みは Web Locks（`storageLock`）および同一プロセス内キューで一体に直列化されるため、同一サイトの複数 Browser タブ・Browser と独立 Web アプリ・複数ホストブラウザタブからの並行書き込みでも上限を超過しません。
- **超過時の挙動**: 上限超過時は `QuotaExceededError`（`DOMException`）を返して既存データを保持します。万一すでに合計 16 MiB を超えるデータが保存されている場合でも自動削除は行わず、容量を増加させる新規作成・拡張更新のみを拒否し、縮小更新・`removeItem()`・`clear()` は安全に受け付けます。
- Browser の通常タブと独立 Web アプリは同一 `siteId` のデータを共有します。

```ts title="window.txun.storage の利用例" sample="browser-runtime-storage"
/** ローカルサイトの永続データブリッジ（window.txun.storage）の安全な利用例。 */
export async function loadAndSaveSiteState(note: string): Promise<{ siteId: string, notes: string[], bytes: number }> {
  const runtime = window.txun
  if (!runtime) throw new Error('window.txun is only available inside TxunOS local site sandboxes.')

  const raw = await runtime.storage.getItem('notes')
  const parsed: string[] = raw ? JSON.parse(raw) as string[] : []
  const next = [...parsed, note]
  await runtime.storage.setItem('notes', JSON.stringify(next))
  const bytes = await runtime.storage.usage()
  return { siteId: runtime.location.siteId, notes: next, bytes }
}
```

<a id="files-bridge"></a>
## `window.txun.files`（明示的なファイル選択・保存）

`TxunFilesBridge` は、利用者の明示的なファイルダイアログ操作（[`useFileDialog`](./dialogs.md#file-dialog)）を介してのみファイルの読み取り・保存を許可します。

- ページ側スクリプトはドライブ一覧の列挙や任意パスへの直接アクセスを行えません。
- `pickFiles()` は 1 ファイルあたり最大 **16 MiB** のスナップショット（`TxunPickedFile`）を返します。キャンセル時は空配列 `[]` を返します。
- `saveFile()` は最大 **16 MiB** の文字列またはバイナリを保存ダイアログで確定された場所へ書き込み、`TxunSaveFileResult`（`{ saved, name, bytes }`）を返します。

```ts title="window.txun.files の利用例" sample="browser-runtime-files"
/** Core 共通ファイルダイアログ経由での明示的な読み込み・保存（window.txun.files）。 */
export async function importAndExportMarkdown(): Promise<string | null> {
  const runtime = window.txun
  if (!runtime) return null

  const picked = await runtime.files.pickFiles({
    title: 'Import Markdown',
    extensions: ['md', 'txt'],
    multiple: false
  })
  const first = picked[0]
  if (!first) return null

  const content = first.text()
  const saved = await runtime.files.saveFile({
    title: 'Export Copy',
    suggestedName: `copy-${first.name}`,
    content,
    mimeType: 'text/markdown',
    extensions: ['md']
  })
  return saved.saved ? (saved.name ?? first.name) : null
}
```

<a id="security-and-differences"></a>
## サンドボックス境界・権限挙動・標準 API との差異

- **解析段階のネットワーク隔離と二重隔離サンドボックス**: 親コンテキストの HTML 解析は純粋 JS の `parse5` で行うため、サンドボックス構築前にブラウザのネットワーク取得は一切発生しません。外側・内側の両 `<iframe sandbox="allow-scripts" srcdoc>` に同一の厳格な CSP（`default-src 'none'`, `frame-src 'none'`, `worker-src 'none'`, `object-src 'none'`, `form-action 'none'`, `base-uri 'none'`）を適用し、`allow-same-origin` を付与しません。信頼済みブートストラップはユーザー由来 `<head>` / `<body>` より先頭に配置して初期化を完了させます。
- **外部通信許可リスト**: 初期状態では `connect-src blob:` のみ許可され、外部オリジン通信はすべてブロックされます。利用者が明示的に完全オリジン（例: `https://api.example.com`）を許可した場合のみ `parse5` 変換と CSP `connect-src` 等で許可されます。通信は親側プロキシではなくサンドボックス自身の `fetch` で実行するため、CORS 制限を迂回せず TxunOS の認証情報や Cookie も付与しません。未許可オリジンへの HTTP 302 リダイレクトも Chromium の CSP により遮断されます。
- **WebRTC・メディア権限**: 信頼済みブートストラップで初期ウィンドウの `RTCPeerConnection` 系グローバルを無効化します。また opaque origin 制約により `navigator.mediaDevices.getUserMedia` はブラウザ仕様上 `SecurityError` となるため、カメラ・マイクは「利用不可」として明示されます。
- **エラー・権限拒否時の例外**:
  - ルート内リソース取得（`localFetch`）が無効なときの `fetch` / `XMLHttpRequest` は `TypeError` で失敗します。
  - 未許可外部オリジンへの `fetch` は `TypeError` および CSP 違反でブロックされます。
  - ストレージの 1 キー 2 MiB・サイト合計 16 MiB・1,000 キー上限を超過する書き込みは `QuotaExceededError`（`DOMException`）で拒否されます。
  - セッション失効・権限変更・データ削除中の `window.txun.*` 呼び出しは `SecurityError` または `AbortError` で拒否されます。

ローカル開発フロー全般は [ローカル Web 開発ガイド](../guide/local-web-development.md#overview)、独立アプリ化は [Web アプリの登録と実行](../guide/web-apps.md#overview) を参照してください。
