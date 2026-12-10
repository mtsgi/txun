---
id: guide/ui-ux
title: UI/UX とレスポンシブ設計
description: Nuxt UI v4 コンポーネント標準、Lucide アイコン規約、コンテナクエリ（@container）によるウィンドウ幅適応とアクセシビリティ方針を解説します。
section: guide
order: 6
keywords:
  - nuxt ui
  - lucide
  - container query
  - responsive
  - theme
  - dark mode
---

<a id="nuxt-ui-first"></a>
## Nuxt UI v4 コンポーネントの標準利用

ネイティブ HTML 要素の素書きを避け、Nuxt UI v4 のコンポーネントとセマンティックトークンを統一利用します。

- **入力系**: `UInput`, `UTextarea`, `USelect`, `USwitch`, `UCheckbox`, `URadioGroup`
- **操作・オーバーレイ**: `UButton`, `UDropdownMenu`, `UContextMenu`, `UPopover`, `UTooltip`, `UModal`
- **表示・ナビ**: `UBadge`, `UKbd`, `UTabs`, `UProgress`, `USkeleton`, `UIcon`, `UAlert`
- **カラーとテーマ**: 固定 RGB 色ではなく `--ui-bg`, `--ui-bg-elevated`, `--ui-text`, `--ui-border`, `--ui-primary` を使用し、ライト・ダーク両テーマへ自動追従させます。

<a id="icon-conventions"></a>
## Lucide アイコンとアイコンのみボタン

- アイコンはすべて `i-lucide-*` プレフィックスで統一します（例: `i-lucide-book-open`, `i-lucide-panel-left`, `i-lucide-search`）。
- ラベルを持たないアイコンのみの `UButton` には必ず `aria-label` を付与し、中央揃え（`justify-content: center`）を適用します。

<a id="container-queries"></a>
## コンテナクエリ（`@container`）と役割分担

TxunOS のウィンドウ枠（`AppWindow.vue`）は `.window-content` に `container-type: inline-size;` を標準設定しています。そのため各アプリはウィンドウサイズの変化に応じて **`@container`** を直接記述できます。

| 対象 | 使用するクエリ | 用途 |
|---|---|---|
| 各アプリコンポーネント（`*App.vue`） | `@container (max-width: ...)` | ウィンドウ狭小化時のサイドバー折りたたみ・縦積み・ラベル非表示 |
| OS シェル（`TaskBar.vue`, `DesktopShell.vue` 等） | `@media (max-width: ...)` | 端末ビューポート幅に基づくモバイル UI 切替 |

実装例は [多言語・レスポンシブ実装クックブック](../cookbook/i18n-responsive.md#responsive-component) を参照してください。

<a id="shared-dialogs-ux"></a>
## 共通ダイアログと破壊的操作

ファイルの選択には `useFileDialog(windowId)` を使います。アプリのウィンドウ ID を渡すと、ダイアログが親の表示状態と寸法に追従します。選択結果はドライブ付きの参照で返り、読み書きは呼び出し元が担当します。[ファイルダイアログ API](../api/dialogs.md#file-dialog) を参照してください。

確認・入力・警告には `window.alert` や独自モーダルではなく [`useWindowDialog`](../api/dialogs.md#window-dialog) を使用します。削除・リセットなどの破壊的操作には必ず `destructive: true` を指定してください。
