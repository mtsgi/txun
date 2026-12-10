---
id: api/notifications-clipboard
title: Notifications & Clipboard
description: API reference for desktop toast notifications (useDesktopNotification) and clipboard history / native sync (useClipboard).
section: api
order: 6
apiGroup: notifications-clipboard
keywords:
  - useDesktopNotification
  - useClipboard
  - useClipboardStore
  - toast
  - clipboard
---

<a id="notifications"></a>
## Desktop Notifications (`useDesktopNotification`)

`useDesktopNotification().notify(title, options)` displays toast notifications via Nuxt UI, supporting `type` (`success` / `error` / `info` / `warning`), `description`, `icon`, and optional `appId` for Screen Time tracking.

<a id="clipboard"></a>
## Clipboard History & Insertion (`useClipboard`)

`useClipboard()` exposes history queries, IndexedDB persistence, native clipboard sync, destructive clear confirmations, and `insertTextToActiveElement()` for inserting text directly at the active input caret.

History paste uses an eligible focused input or restores the last input in the current window. Hidden windows and content behind a modal are ineligible. Clipboard paste events directed to a dialog stay within its surface. Normal app paste events continue to use the desktop window.
