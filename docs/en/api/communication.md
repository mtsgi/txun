---
title: "Notifications and clipboard"
description: "Use desktop toasts and clipboard history with appropriate browser permissions."
order: 150
---

# Notifications and clipboard

<a name="notifications"></a>

## Desktop notifications

Call `useDesktopNotification().notify` with a title and optional description, type, icon or app ID. This creates a toast in the desktop UI. A supplied app ID also updates the notification event used by screen-time tracking.

<a name="clipboard"></a>

## Clipboard and history

Use `useClipboard` for clipboard UI actions and `useClipboardStore` for managed history. `copyText` records the entry and can synchronize with the native clipboard. Browser clipboard reads and writes depend on permission and user activation. Clipboard history is stored by the desktop; let users decide before handling sensitive content.

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: communication -->
