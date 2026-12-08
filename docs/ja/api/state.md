---
title: "ショートカットと永続化"
description: "キーボード操作を統合し、アプリ状態をデスクトップデータベースに保存します。"
order: 170
---

# ショートカットと永続化

<a name="shortcuts"></a>

## ショートカット

Core にデスクトップのショートカット定義とユーザーの上書き設定があります。`useShortcuts` で現在値を読み、`toDefineShortcutKey` で Nuxt UI の `defineShortcuts` 向けに変換します。アプリ固有の操作は利用範囲内でのみ登録し、入力中にデスクトップの操作を妨げないようにします。

<a name="storage"></a>

## IndexedDB のアプリ状態

`useDesktopStorage` にアプリ固有のキーを指定します。`loadState<T>` は `null` を返す場合があります。構造化クローンで保存可能なデータを渡し、書き込みを待ち、呼び出し側でエラーを処理します。アプリの設定とファイルの内容は別に管理します。[設定の永続化](../cookbook/settings.md)を参照してください。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: state -->
