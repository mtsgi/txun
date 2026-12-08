---
title: "ファイルを読み書きする"
description: "既定の OPFS マウントでテキストファイルを読み書きします。"
order: 210
---

# ファイルを読み書きする

<a name="example"></a>

## アプリ自身のメモを保存

ファイルシステム Composable からマウントを含む参照を組み立てます。この例は専用ファイルを確保し、自分で保存した以前の内容を上書きします。

```ts docs/examples/ExampleNotesApp.vue sample=filesystem
async function saveNote(value: string): Promise<string> {
  await fs.restoreMounts()
  const target = { mountId: fs.defaultMountId, path: '/example-note.txt' }
  await fs.writeTextFile(target, value, { overwrite: true })
  return fs.readTextFile(target)
}
```

<a name="errors"></a>

## エラー処理

ユーザー操作で呼び出す部分でストレージと権限のエラーを処理します。ユーザーが保存先を選ぶ場合は[ファイルダイアログ](dialogs.md)を使い、上書き承認の結果を保持します。
