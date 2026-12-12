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

`FileBrowserSidebar` はドライブとお気に入りを表示し、`navigate` と `toggle` を通知します。`expanded`、`treeRows`、`treeErrors` は呼び出し元の `useFileBrowser` から渡します。Files は `drive-heading`・`drive-actions` に管理操作を追加しています。

`FileBrowserEntries` は `entries`、`selected`、`layout`、`available`、`loading` を受け取り、`select` と `activate` を通知します。選択状態はホストが管理します。各コンポーネントは Core Layer で利用できます。

<a id="isolated-html-preview"></a>
## 隔離 HTML プレビュー

IsolatedHtmlPreview は不透明オリジンのフレームに HTML とインライン CSS を表示します。外部取得、親ページ・ストレージへのアクセス、ポップアップ、トップレベル遷移は遮断します。インラインスクリプトは既定で無効です。同じ原文を再読み込みするには revision を変更します。

設定からのデータ削除でも useWindowCloseGuard が呼ばれます。終了準備中に保存とチェックポイントを完了し、失敗やキャンセルでは false を返してください。全ウィンドウ終了後の削除段階には書き込めません。[アプリストレージの契約](devices-storage.md#desktop-storage)も参照してください。

~~~vue title="guarded-preview.vue" sample="guarded-preview"
<script setup lang="ts">
const { windowId } = defineProps<{ windowId: string }>()
const html = ref('')
const dialog = useWindowDialog(windowId)

useWindowCloseGuard(windowId, async () => {
  const snapshot = html.value
  if (!snapshot) return true
  const action = await dialog.choose({
    title: 'Discard the preview?',
    choices: [{ id: 'discard', label: 'Discard', destructive: true }]
  })
  return action === 'discard' && { validate: () => html.value === snapshot }
})
</script>

<template>
  <UTextarea v-model="html" />
  <IsolatedHtmlPreview
    :html="html"
    title="HTML preview"
  />
</template>
~~~
