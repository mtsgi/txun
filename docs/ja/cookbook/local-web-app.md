---
id: cookbook/local-web-app
title: ローカル Web アプリを作る
description: Text Editor → Files → Browser → 独立 Web アプリ登録まで、OPFS 上でオフライン動作するメモ帳アプリを構築・デバッグ・管理する実践チュートリアル。
section: cookbook
order: 7
keywords:
  - cookbook
  - local web app
  - Text Editor
  - Files
  - Browser
  - window.txun.storage
  - Web App Manifest
  - offline
---

<a id="prepare-project"></a>
## 1. OPFS 上にプロジェクトフォルダを作成する

このチュートリアルでは、内蔵 OPFS ドライブ上にオフライン対応のメモ帳アプリ `/sites/quick-memo/` を作成し、Text Editor・Files・Browser・Settings を連携させる一連の流れを体験します。

1. **Files** アプリを開き、内蔵ドライブのルートに `sites` フォルダ、その中に `quick-memo` フォルダを作成します。
2. これから以下の 4 ファイルを配置します。

```text
/sites/quick-memo/
  index.html
  styles.css
  app.js
  manifest.webmanifest
```

<a id="edit-files"></a>
## 2. Text Editor で HTML・CSS・JavaScript を作成する

**Text Editor** を開き、次の内容で各ファイルを `/sites/quick-memo/` に保存します。

```html title="/sites/quick-memo/index.html"
<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Quick Memo</title>
    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="memo-app">
      <h1>Quick Memo</h1>
      <form id="memo-form">
        <input id="memo-input" type="text" placeholder="メモを入力..." required />
        <button type="submit">追加</button>
        <button id="export-btn" type="button">JSON 書き出し</button>
      </form>
      <ul id="memo-list"></ul>
    </main>
    <script type="module" src="./app.js"></script>
  </body>
</html>
```

```css title="/sites/quick-memo/styles.css"
body {
  font-family: system-ui, sans-serif;
  margin: 0;
  padding: 1.5rem;
  background: #0f172a;
  color: #f8fafc;
}
.memo-app {
  max-width: 34rem;
  margin: 0 auto;
}
#memo-form {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 1rem;
}
#memo-input {
  flex: 1;
  padding: 0.5rem;
}
```

<a id="persist-storage"></a>
## 3. `window.txun.storage` と `window.txun.files` を組み込む

ローカルサイトでは [`window.txun.storage`](../api/browser-runtime.md#storage-bridge) を使ってサイト固有の永続データを保存し（1 キー最大 2 MiB・1 サイト合計最大 16 MiB・最大 1,000 キー、超過時は `QuotaExceededError`）、[`window.txun.files`](../api/browser-runtime.md#files-bridge) で利用者の明示操作によるバックアップ書き出しを実装できます。以下は `app.js` のコアロジック例です。

```ts title="/sites/quick-memo/app.js（型検証済みコアロジック）" sample="browser-runtime-memo-app"
/** オフライン ToDo / メモアプリ用スクリプト例（app.js）。 */
export interface MemoItem {
  id: string
  text: string
  done: boolean
}

export async function createMemoController(storageKey = 'memo-items') {
  const runtime = window.txun
  if (!runtime) throw new Error('TxunOS local runtime is required')
  const api = runtime

  async function readAll(): Promise<MemoItem[]> {
    const raw = await api.storage.getItem(storageKey)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as unknown
      return Array.isArray(parsed) ? parsed as MemoItem[] : []
    } catch {
      return []
    }
  }

  async function writeAll(items: MemoItem[]): Promise<void> {
    await api.storage.setItem(storageKey, JSON.stringify(items))
  }

  async function addItem(text: string): Promise<MemoItem[]> {
    const items = await readAll()
    const next = [...items, { id: crypto.randomUUID(), text: text.trim(), done: false }]
    await writeAll(next)
    return next
  }

  async function exportBackup(): Promise<boolean> {
    const items = await readAll()
    const res = await api.files.saveFile({
      suggestedName: 'memos-backup.json',
      content: JSON.stringify(items, null, 2),
      mimeType: 'application/json',
      extensions: ['json']
    })
    return res.saved
  }

  return { readAll, addItem, exportBackup }
}
```

<a id="run-and-debug"></a>
## 4. Browser で実行し、ライブリロードと DevTools を使う

1. **Browser** のホーム画面で「プロジェクトフォルダを開く」を選び、`/sites/quick-memo` を選択します（または Files で `index.html` の「別のアプリで開く」→ Browser を選びます）。
2. アドレスバーに `txun://local/txunos-default/sites/quick-memo/~/index.html` が表示され、仮想 HTTP エンジン上で実行されます。
3. **ライブリロード**: Text Editor で `styles.css` の背景色や `index.html` の見出しを変更して保存（`Ctrl/Cmd+S`）すると、デバウンス後に Browser タブが自動再読み込みされます。ウィンドウが非表示の間の変更は復帰時にまとめて反映されます。
4. **DevTools**: ツールバーの DevTools ボタン（または `F12`）を開き、以下を確認します。
   - **Console**: `console.log()` や例外メッセージのフィルタ検索
   - **Network**: `./styles.css` や `./app.js` などのローカル取得ステータスと所要時間
   - **Application**: `window.txun.storage` に保存された `memo-items` キーと論理使用量
   - **Device**: モバイル幅（390px 等）に切り替えたレスポンシブ表示
5. 必要であればアドレスバー左のサイト情報ポップオーバーから「プロジェクトとして登録」を行うと、ホーム画面から 1 クリックで再起動できます（原本フォルダに設定ファイルは生成されません）。

<a id="manifest-and-webapp"></a>
## 5. Manifest を作成して独立 Web アプリとして登録する

`/sites/quick-memo/manifest.webmanifest` を作成します。

```json title="/sites/quick-memo/manifest.webmanifest"
{
  "name": "Quick Memo",
  "short_name": "Memo",
  "description": "OPFS 上で動作するオフラインメモ帳",
  "start_url": "/index.html",
  "scope": "/",
  "theme_color": "#0ea5e9"
}
```

1. Browser のツールバーから「Web アプリとして登録」を開き、「Manifest / メタデータを取得」をクリックします。
2. 読み込まれたアプリ名・説明・開始ページ・スコープ・テーマ色を確認（必要に応じて手動編集）し、「タスクバーにピン留め」を ON にして保存します。
3. Manifest の内容だけで外部通信やデバイス権限が自動許可されることはありません。

<a id="launch-offline-manage"></a>
## 6. 起動・オフライン利用・Settings でのデータ管理と解除

- **起動**: ランチャー一覧またはタスクバーのピン留めアイコンから「Quick Memo」を起動します。アドレスバーやタブバーのない独立ウィンドウで起動し、Browser タブで保存したメモがそのまま共有表示されます。
- **オフライン利用**: OS シェルがキャッシュ済みであれば、ネットワークを切断したオフライン状態でもランチャーやタスクバーから起動・メモ追加・永続保存が完結します。
- **Settings での管理と登録解除**:
  1. **Settings** → **アプリ** を開き、「Web アプリ」フィルターで「Quick Memo」を選択します。
  2. 共有ストレージ使用量（Browser と二重計上されません）と 4 状態のサイト権限を確認できます。
  3. 「登録解除」を押すと、起動中のウィンドウを終了ガード付きで閉じたうえで「データを保持して解除」または「サイトデータも削除」を選べます。どちらを選んでも `/sites/quick-memo/` の原本ファイルは一切消去されません。

各 API の完全な仕様は [Browser ランタイム API](../api/browser-runtime.md#overview)、内部設計と制約は [ローカル Web 開発ガイド](../guide/local-web-development.md#overview) および [Web アプリの登録と実行](../guide/web-apps.md#overview) を参照してください。
