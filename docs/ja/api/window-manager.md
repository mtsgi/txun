---
id: api/window-manager
title: ウィンドウ管理・仮想デスクトップ
description: useWindowManager・useVirtualDesktop・useDesktopStore・useShortcuts とウィンドウ座標計算ユーティリティの API リファレンス。
section: api
order: 2
apiGroup: window-manager
keywords:
  - useWindowManager
  - useVirtualDesktop
  - useDesktopStore
  - useShortcuts
  - detectSnapZone
  - AppMeta
  - WindowState
---

<a id="window-manager-composable"></a>
## ウィンドウ管理コンポーザブル

アプリからウィンドウを開閉したり、テーマ・表示言語を切り替えたりする場合は、副作用（カラーモード同期・i18n ロケール同期）を内包する `useWindowManager()` を優先して使用します。

<a id="desktop-store"></a>
## `useDesktopStore` とアプリ登録

新規アプリ Layer は起動プラグインで `useDesktopStore().registerApp(meta)` を呼び出します。`AppMeta` に指定する `component` はグローバル auto-import 名（例: `AppsMyApp`）と一致させてください。

<a id="virtual-desktops-and-geometry"></a>
## 仮想デスクトップと純粋な座標計算

- 仮想デスクトップ操作および Mission Control / Overview の開閉は `useVirtualDesktop()` を経由します。
- `detectSnapZone`, `applySnapZone`, `clampPosition`, `cascadePosition` は Vue / Nuxt 非依存の純粋関数であり、タスクバーの上下左右配置（`TaskbarInsets`）を考慮したウィンドウ境界を計算します。

<a id="window-close-guards"></a>
## ウィンドウ終了ガード

アプリのセットアップでウィンドウ ID を指定してガードを登録します。Core が最小化中や別デスクトップの所有ウィンドウも前面に出します。false を返すと終了を中止します。段階的な承認は要求全体の承認後に再検証・確定されます。closeWindow、closeWindows または removeDesktop の結果は await で確認します。
