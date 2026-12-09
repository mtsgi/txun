---
id: api/components
title: Shared Components
description: Props, emits, and integration notes for @txun/core Vue components including DesktopShell, DesktopAppWindow, shared dialogs, DesktopTaskBar, and DesktopAppLauncher.
section: api
order: 8
apiGroup: components
keywords:
  - DesktopShell
  - DesktopAppWindow
  - DesktopWindowDialog
  - DesktopFileDialog
  - FileBrowserToolbar
  - FileBrowserSidebar
  - FileBrowserEntries
  - DesktopIntentChooser
  - DesktopTaskBar
  - DesktopAppLauncher
---

<a id="desktop-shell"></a>
## `DesktopShell` & Global Hosts

Mounting a single `<DesktopShell />` in the host entry page (`app/pages/index.vue`) initializes the wallpaper, window container, taskbar, launcher, spotlight, shared dialogs, and Intent chooser modals.

<a id="app-window"></a>
## `DesktopAppWindow` & Container Queries

Each app component is rendered inside `DesktopAppWindow`'s `.window-content` container, which already sets `container-type: inline-size`. App layers can write `@container (max-width: ...)` rules directly without re-declaring container context.

<a id="file-browser"></a>
## Shared File Browser

`FileBrowserToolbar` takes the current folder and history availability and emits `navigate`, `back`, `forward`, `up`, and `refresh`. Bind the `layout`, `search`, `recursive`, and `sort` models. Add host controls in the `leading` and `actions` slots.

`FileBrowserSidebar` shows drives and favorites and emits `navigate` and `toggle`. Pass `expanded`, `treeRows`, and `treeErrors` from the host’s `useFileBrowser`. Files adds its drive and favorite management in the `drive-heading`, `drive-actions`, and `legacy-favorites` slots.

`FileBrowserEntries` takes `entries`, `selected`, `layout`, `available`, and `loading`, and emits `select` and `activate`. The host owns the selection. All three components are available from the Core layer.
