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
  - FileBrowserToolbar
  - FileBrowserSidebar
  - FileBrowserEntries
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

<a id="file-browser"></a>
## 共通ファイル閲覧 UI

`FileBrowserToolbar` は `current` と履歴の有無を受け取り、`navigate`・`back`・`forward`・`up`・`refresh` を通知します。表示・検索・並び替えは `layout`・`search`・`recursive`・`sort` のモデルで接続し、`leading` と `actions` に独自の操作を差し込めます。

`FileBrowserSidebar` はドライブとお気に入りを表示し、`navigate` と `toggle` を通知します。`expanded`、`treeRows`、`treeErrors` は呼び出し元の `useFileBrowser` から渡します。Files は `drive-heading`・`drive-actions`・`legacy-favorites` に管理操作を追加しています。

`FileBrowserEntries` は `entries`、`selected`、`layout`、`available`、`loading` を受け取り、`select` と `activate` を通知します。選択状態はホストが管理します。各コンポーネントは Core Layer で利用できます。
