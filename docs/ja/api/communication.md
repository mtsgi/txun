---
title: "通知とクリップボード"
description: "デスクトップのトーストとクリップボード履歴をブラウザ権限に応じて使用します。"
order: 150
---

# 通知とクリップボード

<a name="notifications"></a>

## デスクトップ通知

`useDesktopNotification().notify` にタイトルと任意の説明、通知種別、アイコン、アプリ ID を渡します。デスクトップ UI のトーストが表示されます。アプリ ID を指定した場合は、スクリーンタイム計測に使用する通知イベントも更新します。

<a name="clipboard"></a>

## クリップボードと履歴

クリップボード UI 操作には `useClipboard`、履歴管理には `useClipboardStore` を利用します。`copyText` は履歴に項目を追加し、ネイティブクリップボードとも同期できます。ブラウザの読み書きは権限とユーザー操作に依存します。機密コンテンツを扱う前に利用者に操作を委ねます。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: communication -->
