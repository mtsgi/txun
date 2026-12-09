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
## ファイル選択・読み込み・バックアップ保存

`useFileDialog()`、`useFileSystem()`、`useWindowDialog(windowId)`、`useDesktopNotification()` を組み合わせることで、OPFS 内蔵ドライブと外部マウントを区別せず安全にファイル操作を実装できます。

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
## 他ウィンドウからの変更購読

ファイルマネージャーやターミナルでの変更を反映したい場合は `const stop = fileSystem.subscribe(change => ...)` を登録し、`onUnmounted(stop)` で解除します。API 詳細は [ファイルシステム API リファレンス](../api/filesystem.md#fileref-model) を参照してください。
