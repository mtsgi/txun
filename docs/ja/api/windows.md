---
title: "アプリ登録とウィンドウ"
description: "アプリの登録、ウィンドウ状態、共通コンポーネント、配置を参照します。"
order: 100
---

# アプリ登録とウィンドウ

<a name="registration"></a>

## 登録と起動

Layer のプラグインで `registerApp` に `AppMeta` を渡します。`useWindowManager().openApp(id)` は登録済みアプリを探し、ウィンドウ ID または `undefined` を返します。ID をフォーカス、最小化、復元、終了、[ダイアログ](dialogs.md)の所有元に使います。`WindowState.args` は起動時の初期値です。アプリへのデータ配送には [Intent](intent.md) を使います。

<a name="lifecycle"></a>

## ライフサイクルと再利用

`multiInstance: false` の通常起動では、アクティブな仮想デスクトップ上の既存インスタンスが再利用されます。Intent は宣言された起動方針を使用します。最小化とフォーカスは状態を変更し、閉じるとウィンドウが破棄されます。`DesktopShell` がランチャーと共通オーバーレイを持ち、各アプリを `DesktopAppWindow` で包みます。

<a name="geometry"></a>

## ウィンドウ配置

純粋なウィンドウユーティリティでスナップ領域、調整後の境界、制限内の位置を計算できます。配置先のビューポートの境界とタスクバーのインセットを渡します。デスクトップの切替とウィンドウ移動には[仮想デスクトップのアクション](desktops.md)を使います。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: windows -->
