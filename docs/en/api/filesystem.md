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
