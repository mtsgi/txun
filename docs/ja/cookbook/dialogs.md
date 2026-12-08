---
title: "共通ダイアログを使う"
description: "テキストファイルを選択して、ウィンドウの破壊的な操作を確認します。"
order: 230
---

# 共通ダイアログを使う

<a name="example"></a>

## 選択と確認

`useWindowDialog(windowId)` と `useFileDialog()` でダイアログを取得します。キャンセルは通常の結果として扱います。確定を求める前に現在の値を保持します。

```ts docs/examples/ExampleNotesApp.vue sample=dialogs
async function loadNote(): Promise<void> {
  const target = await files.open({ mode: 'open-file', filters: ['.txt'] })
  if (!target || Array.isArray(target)) return
  note.value = await fs.readTextFile(target)
}

async function clearNote(): Promise<void> {
  const value = note.value
  const confirmed = await dialog.confirm({
    title: t('apps.exampleNotes.clear'),
    destructive: true
  })
  if (confirmed && note.value === value) note.value = ''
}
```
