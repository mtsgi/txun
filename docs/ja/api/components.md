---
id: api/components
title: 共通コンポーネント
description: "@txun/core が提供する DesktopShell・AppWindow・各種共通モーダル・TaskBar・AppLauncher の Props・Emits・構成を解説します。"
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
## `DesktopShell` とグローバルホスト

ホストアプリケーションのエントリーページ（`app/pages/index.vue`）に `<DesktopShell />` を 1 つ配置するだけで、壁紙・ウィンドウコンテナ・タスクバー・ランチャー・スポットライト・共通ダイアログ・Intent 選択モーダルが一括起動します。

<a id="app-window"></a>
## `AppWindow` とコンテナクエリ

各アプリは `AppWindow` 内の `.window-content`（`container-type: inline-size` 設定済み）にマウントされます。アプリコンポーネント自身は `container-type` を再宣言せず、そのまま `@container (max-width: ...)` を記述してウィンドウ幅へ適応できます。
