---
title: "Apps and windows"
description: "Registration, window state, shared components and window geometry."
order: 100
---

# Apps and windows

<a name="registration"></a>

## Registration and opening

Use `registerApp` with an `AppMeta` record in the layer plugin. `useWindowManager().openApp(id)` finds a registered app and returns its window ID or `undefined`. Use that ID to focus, minimize, restore, close or own a [dialog](dialogs.md). `WindowState.args` is an initialization channel when opening a window; use [Intent](intent.md) for data delivery to a receiving app.

<a name="lifecycle"></a>

## Lifecycle and reuse

`multiInstance: false` lets an ordinary launch reuse an existing instance on the active virtual desktop. Intent uses its own declared window policy. Minimize and focus affect window state; closing discards that window. `DesktopShell` hosts the launcher and shared overlays and renders `DesktopAppWindow` around each application.

<a name="geometry"></a>

## Window geometry

Use the pure window utilities to calculate snap zones, adjusted bounds, and clamped positions. Pass the bounds and taskbar insets of the destination viewport. Use [virtual desktop actions](desktops.md) for switching workspaces and moving windows.

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: windows -->
