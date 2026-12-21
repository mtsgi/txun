---
id: api/window-manager
title: Window Manager & Virtual Desktop
description: API reference for useWindowManager, useVirtualDesktop, useDesktopStore, useShortcuts, and pure window geometry utilities.
section: api
order: 2
apiGroup: window-manager
keywords:
  - useWindowManager
  - useVirtualDesktop
  - useDesktopStore
  - useShortcuts
  - detectSnapZone
  - AppMeta
  - WindowState
---

<a id="window-manager-composable"></a>
## Window Manager Composable

Prefer `useWindowManager()` when opening/closing windows or toggling theme and locale from apps, as it keeps Pinia state synchronized with Nuxt UI color mode and `@nuxtjs/i18n`.

<a id="desktop-store"></a>
## `useDesktopStore` & App Registration

Independent app layers register themselves during startup by calling `useDesktopStore().registerApp(meta)`. Ensure `AppMeta.component` matches the globally auto-imported component name (e.g., `AppsMyApp`).

- Runtime-registered apps (such as standalone Web Apps) declare `origin: 'dynamic'` and use `registerApp(meta, { replace: true })` and `unregisterApp(id)`. Core prevents dynamic apps from overwriting or unregistering built-in apps.
- `pinnedAppIds` is the single source of truth for Taskbar pinning via `pinAppToTaskbar` and `unpinAppFromTaskbar`. See [Web App Registration and Execution](../guide/web-apps.md#window-launcher-taskbar).

<a id="virtual-desktops-and-geometry"></a>
## Virtual Desktops & Pure Geometry Utilities

- Use `useVirtualDesktop()` to manage workspaces and toggle Overview (Mission Control).
- `detectSnapZone`, `applySnapZone`, `clampPosition`, and `cascadePosition` are Vue/Nuxt-free pure functions that respect four-edge `TaskbarInsets`.

<a id="window-close-guards"></a>
## Window close guards

Register the guard during app setup using the window ID. Core surfaces the dialog owner even when minimized or on another virtual desktop. Return false to veto close. A staged approval validates and finalizes only after the whole request is approved. Await closeWindow, closeWindows, or removeDesktop to obtain the result.
