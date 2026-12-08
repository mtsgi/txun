---
title: "Filesystem, OPFS and FileRef"
description: "Use explicit mount-scoped file references with the desktop filesystem."
order: 120
---

# Filesystem, OPFS and FileRef

<a name="mounts"></a>

## Mounts and references

A `FileRef` contains a `mountId` and `path`. Paths are absolute within a mount, so `/` means that mount's root. `defaultMountId` identifies the default OPFS drive; the filesystem also supports named internal drives and mounted external directories when the browser offers directory access. Keep the mount ID alongside the path in navigation, favorites, dialogs and Intent.

<a name="operations"></a>

## Read, write and transfer

Await `restoreMounts` before resolving drives on startup. Use `listDirectory` and `stat` to inspect entries, then `readTextFile` or `readFileBlob` depending on how the contents are used. Writes, copy and move take explicit destination references; pass `overwrite: true` only after the intended overwrite is confirmed. Subscribe to changes for live listings and unsubscribe when the component scope ends. See the [read and write recipe](../cookbook/files.md).

<a name="permissions"></a>

## Permissions and failure

Request external directory handles or permission in response to a user gesture. Report `DesktopFileSystemError.code` and allow a retry when the missing permission can be restored. OPFS is origin-scoped; estimate and request storage persistence through the API and treat browser quota and persistence as variable.

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: filesystem -->
