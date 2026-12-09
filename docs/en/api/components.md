---
id: api/components
title: Shared Components
description: Props, emits, and integration notes for @txun/core Vue components including DesktopShell, AppWindow, shared dialogs, TaskBar, and AppLauncher.
section: api
order: 8
apiGroup: components
keywords:
  - DesktopShell
  - AppWindow
  - DesktopWindowDialog
  - DesktopFileDialog
  - DesktopIntentChooser
  - TaskBar
  - AppLauncher
---

<a id="desktop-shell"></a>
## `DesktopShell` & Global Hosts

Mounting a single `<DesktopShell />` in the host entry page (`app/pages/index.vue`) initializes the wallpaper, window container, taskbar, launcher, spotlight, shared dialogs, and Intent chooser modals.

<a id="app-window"></a>
## `AppWindow` & Container Queries

Each app component is rendered inside `AppWindow`'s `.window-content` container, which already sets `container-type: inline-size`. App layers can write `@container (max-width: ...)` rules directly without re-declaring container context.
