---
id: api/notifications-clipboard
title: 通知・クリップボード
description: デスクトップトースト通知 useDesktopNotification およびクリップボード履歴・ネイティブ連携 useClipboard の API リファレンス。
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
## デスクトップ通知（`useDesktopNotification`）

`useDesktopNotification().notify(title, options)` は Nuxt UI のトーストシステムを介して通知を表示します。`type`（`success` / `error` / `info` / `warning`）、`description`、`icon`、`appId` を指定できます。

<a id="clipboard"></a>
## クリップボード履歴と貼り付け（`useClipboard`）

`useClipboard()` はテキスト・HTML・画像・ファイル参照の履歴管理、IndexedDB 永続化、ネイティブクリップボード同期、および `insertTextToActiveElement()` によるアクティブ入力要素への直接挿入を提供します。
