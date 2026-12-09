---
id: cookbook/file-operations
title: File Operations & File Dialogs
description: Practical recipe combining useFileDialog, useFileSystem (OPFS & external mounts), and typed results for reading and saving files.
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
## Select, Read, and Save Files

Pass your app’s window ID to `useFileDialog(windowId)`. Multiple references stay in selection order across drives. After the user confirms a save location, the app calls `writeTextFile` or `writeFile`.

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
## Subscribing to Cross-Window Changes

Call `const stop = fileSystem.subscribe(change => ...)` and pass `stop` to `onUnmounted(stop)` to refresh your view whenever File Manager or Terminal modifies a file. See the [File System API Reference](../api/filesystem.md#fileref-model).
