---
title: "Shortcuts and persistence"
description: "Integrate keyboard shortcuts and persist app state in the desktop database."
order: 170
---

# Shortcuts and persistence

<a name="shortcuts"></a>

## Shortcuts

Core defines the desktop shortcut catalogue and user overrides. `useShortcuts` reads the current values; `toDefineShortcutKey` converts a shortcut for Nuxt UI's `defineShortcuts`. Register app-local shortcuts within their interaction scope and avoid overriding desktop bindings when an input has focus.

<a name="storage"></a>

## IndexedDB app state

Use `useDesktopStorage` with an app-specific key. `loadState<T>` may return `null`. Write structured-cloneable data, await writes, and handle errors at the call site. Store application preferences separately from filesystem content. See [settings persistence](../cookbook/settings.md).

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: state -->
