---
title: "仮想デスクトップ"
description: "仮想デスクトップを管理し、ウィンドウを移動します。"
order: 110
---

# 仮想デスクトップ

<a name="operations"></a>

## アクションと Overview

セットアップで `useVirtualDesktop` を利用します。デスクトップの追加、改名、ID 指定の切替、前・次への移動ができます。`moveWindowToDesktop` にウィンドウ ID と移動先の ID を渡します。`openOverview` と `closeOverview` は切替 UI を制御します。配列インデックスの代わりに `VirtualDesktop` の ID を保持し、非同期の UI 操作に使います。

<a name="persistence"></a>

## ワークスペースの状態

デスクトップとウィンドウの状態はシェルが管理します。アプリ固有の設定には[デスクトップストレージ](state.md)を利用します。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: desktops -->
