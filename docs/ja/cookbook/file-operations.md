---
id: cookbook/file-operations
title: ファイル操作とダイアログ連携
description: useFileDialog でファイルを選び、useFileSystem（OPFS / 外部マウント）で読み書き・バックアップする実践レシピです。
section: cookbook
order: 2
keywords:
  - cookbook
  - file operations
  - useFileSystem
  - useFileDialog
  - FileRef
  - OPFS
---

<a id="open-and-read"></a>
## ファイルを選んで読み込む・保存する

アプリのウィンドウ ID を `useFileDialog(windowId)` に渡します。複数選択の配列はドライブをまたいでも選択順です。保存先を確定した後に、アプリが `writeTextFile` または `writeFile` を呼び出します。

```ts title="file-operations.ts" sample="file-operations"
import { useFileDialog } from '@txun/core/composables/useFileDialog'
import type { FileDialogFormat } from '@txun/core/composables/useFileDialog'
import type { FileRef } from '@txun/core/stores/filesystem'

const markdown: FileDialogFormat = {
  id: 'markdown',
  label: 'Markdown',
  extensions: ['md'],
  mimeTypes: ['text/markdown'],
  defaultExtension: 'md'
}

/** Markdown を 1 ファイル選んで読み込む。 */
export async function openAndReadNote(windowId: string): Promise<{ ref: FileRef, text: string } | null> {
  const fs = useFileSystem()
  const dialog = useFileDialog(windowId)
  const ref = await dialog.openFile({ formats: [markdown] })
  return ref ? { ref, text: await fs.readTextFile(ref) } : null
}

/** 複数ドライブから選んだファイルを選択順に読み込む。 */
export async function openAndReadNotes(windowId: string): Promise<string[] | null> {
  const fs = useFileSystem()
  const dialog = useFileDialog(windowId)
  const picked = await dialog.openFiles({
    formats: [markdown, { id: 'text', label: 'Text files', mimeTypes: ['text/*'] }]
  })
  return picked && await Promise.all(picked.map(ref => fs.readTextFile(ref)))
}

/** 保存先を選び、呼び出し元が内容を書き込む。 */
export async function saveNote(windowId: string, text: string): Promise<FileRef | null> {
  const fs = useFileSystem()
  const dialog = useFileDialog(windowId)
  const picked = await dialog.saveFile({
    suggestedName: 'Note',
    formats: [markdown, { id: 'all', label: 'All files', allFiles: true }]
  })
  if (!picked) return null
  await fs.writeTextFile(picked.file, text, { overwrite: picked.overwrite })
  return picked.file
}
```

<a id="live-sync"></a>
## 他ウィンドウからの変更購読

ファイルマネージャーやターミナルでの変更を反映したい場合は `const stop = fileSystem.subscribe(change => ...)` を登録し、`onUnmounted(stop)` で解除します。API 詳細は [ファイルシステム API リファレンス](../api/filesystem.md#fileref-model) を参照してください。
