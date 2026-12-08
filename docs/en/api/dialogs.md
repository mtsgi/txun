---
title: "Shared dialogs"
description: "Prompt, confirm and select files with the desktop shell dialogs."
order: 140
---

# Shared dialogs

<a name="window"></a>

## Window dialog

Use `useWindowDialog(windowId)` for `alert`, `confirm` and `prompt`. `confirm` resolves to a boolean; a cancelled prompt resolves to `null`. Use `destructive: true` for destructive operations, capture the target before opening the dialog and check that it is still valid after confirmation. The shell presents this API through `DesktopWindowDialog`.

<a name="files"></a>

## File dialog

`useFileDialog().open` accepts open-file, open-directory and save-file modes. It can return a `FileDialogResult`, an array of results for multiselect, or `null` on cancellation. Results carry explicit mount references and can record an approved overwrite. The shell provides `DesktopFileDialog`; see the [working example](../cookbook/dialogs.md).

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: dialogs -->
