---
id: api/dialogs
title: Dialogs
description: API reference for window-scoped confirm/prompt/alert dialogs (useWindowDialog) and shared file picker/save dialogs (useFileDialog).
section: api
order: 5
apiGroup: dialogs
keywords:
  - useWindowDialog
  - useFileDialog
  - confirm
  - prompt
  - alert
  - destructive
---

<a id="window-dialog"></a>
## Window Dialogs (`useWindowDialog`)

Call `useWindowDialog(props.windowId)` inside app components and `await` `prompt`, `confirm`, or `alert`. Pending requests are automatically cancelled (`null` / `false`) if the owning window closes.

> [!WARNING]
> Always set `destructive: true` for delete or reset confirmations, capture the target before prompting, and verify the target still exists before mutating after confirmation.

Regular requests, including file dialogs, appear in arrival order within each window. Overwrite and folder-name prompts appear above the file dialog, with keyboard input going to the top dialog. Call `useWindowDialog()` without `windowId` for a desktop-wide dialog.

<a id="file-dialog"></a>
## Shared File Dialog

`useFileDialog(windowId)` opens a dialog sized to the owning window. Files and directories are identified by `{ mountId, path }`. Each method returns `null` on cancellation.

In a short window, scroll within the dialog to reach the file list, inputs, and action buttons. The window controls remain in the title bar.

| Operation | Confirmed result |
| --- | --- |
| `openFile(options?)` | A single file `FileRef` |
| `openFiles(options?)` | `FileRef[]` in selection order, including across folders and drives |
| `openDirectory(options?)` | The selected folder as a `FileRef`, or the current folder if there is no selection |
| `saveFile(options?)` | A `FileSaveResult` with the destination `file`, selected `format`, and `overwrite` permission |

The starting folder is the available `initialDirectory`, the app’s last confirmed folder, or the default drive root, in that order. File selection and saving support named `formats` with extensions, MIME types, and wildcards such as `image/*` or `*/*`. A format with `allFiles: true` leaves the filename extension as entered.

Saving starts with `suggestedName`. If the name has no extension, the selected format’s `defaultExtension` is appended. An explicit mismatched extension produces a warning. If the final path identifies an existing file, the dialog asks for overwrite approval. After confirmation, pass `file` and `overwrite` to the file system and handle collisions or permission errors from the write.

See the [file operations recipe](../cookbook/file-operations.md#open-and-read) for single selection, multiple selection and saving examples.

<a id="multiple-choices"></a>
## Multiple actions

Choose a named action with useWindowDialog(windowId).choose(). Each choice has an ID and label and may use the destructive style. The result is the choice ID or null.
