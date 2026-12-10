---
id: api/filesystem
title: File System, OPFS & FileRef
description: API reference for useFileSystem, FileRef, OPFS internal drives, external mounts, error codes, and path utilities.
section: api
order: 3
apiGroup: filesystem
keywords:
  - useFileSystem
  - useFileSystemStore
  - FileRef
  - OPFS
  - normalizeFsPath
  - DesktopFileSystemError
---

<a id="fileref-model"></a>
## Explicit Reference Model (`FileRef`)

TxunOS file system APIs never rely on an implicit global drive. Every operation accepts an explicit `FileRef` (`{ mountId, path }`).

- The built-in OPFS drive uses the constant `DEFAULT_MOUNT_ID`.
- External mounts opened via the File System Access API share the exact same `useFileSystem()` methods for reading, writing, copying, and moving files.

<a id="error-and-subscriptions"></a>
## Error Classification & Change Subscriptions

- Failures are normalized to `DesktopFileSystemError` with a typed `code: FileSystemErrorCode`, convertible to localized user messages via `useFileSystemMessages()`.
- Subscribe to cross-window file mutations using `useFileSystem().subscribe(listener)`. See the [File Operations Cookbook](../cookbook/file-operations.md#open-and-read) for a complete example.

<a id="verified-write"></a>
## Conditional writes

Use the same captured bytes and metadata for the loaded document and its version. expectedVersion is checked inside the TxunOS mutation queue. A mismatch raises FILE_CHANGED and writeId identifies the successful notification. Web Locks coordinate cooperating TxunOS browser tabs. Native applications and code outside this lock can change the file between verification and commit. Re-read after writing when the resulting revision must be confirmed.

~~~ts title="verified-save.ts" sample="verified-save"
export async function saveVerifiedText(windowId: string, text: string): Promise<boolean> {
  const filesystem = useFileSystem()
  const result = await useFileDialog(windowId).saveFile({
    suggestedName: 'notes.txt',
    verifyTargetVersion: true
  })
  if (!result) return false
  await filesystem.writeTextFile(result.file, text, {
    overwrite: result.overwrite,
    expectedVersion: result.expectedVersion,
    writeId: crypto.randomUUID()
  })
  return true
}
~~~
