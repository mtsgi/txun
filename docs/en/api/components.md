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
