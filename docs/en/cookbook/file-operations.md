---
id: cookbook/file-operations
title: File Operations & File Dialogs
description: Practical recipe combining useFileDialog, useFileSystem (OPFS & external mounts), and useWindowDialog for reading and backing up files.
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
## Picking, Reading, and Backing Up Files

Combine `useFileDialog()`, `useFileSystem()`, `useWindowDialog(windowId)`, and `useDesktopNotification()` to operate transparently across both built-in OPFS drives and external mounts:

```ts title="file-operations.ts" sample="file-operations"
import type { FileRef } from '@txun/core/stores/filesystem'

/** ファイル選択ダイアログで Markdown を開き、内容を読み込む例。 */
export async function openAndReadNote(windowId: string): Promise<{ ref: FileRef, text: string } | null> {
  const fileSystem = useFileSystem()
  const fileDialog = useFileDialog()
  const dialog = useWindowDialog(windowId)
  const { notify } = useDesktopNotification()

  const picked = await fileDialog.open({
    mode: 'open-file',
    filters: ['md', 'txt'],
    initialPath: '/Documents'
  })

  if (!picked || Array.isArray(picked)) return null

  const ref: FileRef = { mountId: picked.mountId, path: picked.path }
  const text = await fileSystem.readTextFile(ref)
  notify(`Loaded ${ref.path}`, { type: 'success', icon: 'i-lucide-file-text' })

  const shouldSaveCopy = await dialog.confirm({
    title: 'Backup',
    description: `Create a backup copy of ${ref.path}?`
  })
  if (shouldSaveCopy) {
    await fileSystem.writeTextFile({ mountId: ref.mountId, path: `${ref.path}.bak` }, text)
  }

  return { ref, text }
}
```

<a id="live-sync"></a>
## Subscribing to Cross-Window Changes

Call `const stop = fileSystem.subscribe(change => ...)` and pass `stop` to `onUnmounted(stop)` to refresh your view whenever File Manager or Terminal modifies a file. See the [File System API Reference](../api/filesystem.md#fileref-model).
