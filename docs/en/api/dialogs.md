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

<a id="file-dialog"></a>
## Shared File Dialog (`useFileDialog`)

Call `useFileDialog().open({ mode, filters, multiple, initialPath, mountId })` to launch the unified file picker, directory picker, or save-as dialog across OPFS internal drives and external mounts.
