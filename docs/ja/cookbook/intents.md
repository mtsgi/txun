---
title: "Intent を送受信する"
description: "ドキュメントの特定見出しを開き、ウィンドウでテキストを受信します。"
order: 220
---

# Intent を送受信する

<a name="example"></a>

## URL の送信とテキストの受信

ウィンドウ ID で送信元と受信口をアプリに紐づけます。[登録の例](minimal-app.md#register)で受信能力を宣言します。

```ts docs/examples/ExampleNotesApp.vue sample=intent
const { dispatchIntent } = useIntent(windowId)
async function openFilesystemDocs() {
  return await dispatchIntent({
    action: 'open',
    items: [{ kind: 'url', url: 'txun://docs/api/filesystem#operations' }]
  })
}

useAppIntent(windowId, ({ items }, signal) => {
  for (const item of items) {
    if (!signal.aborted && item.kind === 'text') note.value = item.text
  }
})
```

<a name="results"></a>

## 配送結果を確認する

返された全体ステータスまたは項目別の結果を使い、キャンセルや受信アプリの不在を案内します。ダウンロードなど時間のかかる処理は、await の後で AbortSignal を再確認します。[Intent リファレンス](../api/intent.md)。
