---
id: api/components
title: 共通コンポーネント
description: "@txun/core が提供する DesktopShell・DesktopAppWindow・各種共通モーダル・DesktopTaskBar・DesktopAppLauncher の Props・Emits・構成を解説します。"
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
## `DesktopShell` とグローバルホスト

ホストアプリケーションのエントリーページ（`app/pages/index.vue`）に `<DesktopShell />` を 1 つ配置するだけで、壁紙・ウィンドウコンテナ・タスクバー・ランチャー・スポットライト・共通ダイアログ・Intent 選択モーダルが一括起動します。

<a id="app-window"></a>
## `DesktopAppWindow` とコンテナクエリ

各アプリは `DesktopAppWindow` 内の `.window-content`（`container-type: inline-size` 設定済み）にマウントされます。アプリコンポーネント自身は `container-type` を再宣言せず、そのまま `@container (max-width: ...)` を記述してウィンドウ幅へ適応できます。
