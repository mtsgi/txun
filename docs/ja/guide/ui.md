---
title: "UI・多言語・レイアウト"
description: "Nuxt UI、コンテナクエリ、i18n を使った TxunOS アプリを作ります。"
order: 50
---

# UI・多言語・レイアウト

<a name="ui"></a>

## コントロールとアクセシビリティ

`UButton`、`UInput`、`UTabs`、`UDropdownMenu` など Nuxt UI のコントロールを優先します。両テーマで機能するセマンティックカラーと Nuxt UI の変数を使います。アイコンのみの操作にはラベルを付け、キーボードで操作できるようにします。入力と確認には[共通ダイアログ](../api/dialogs.md)を利用します。

<a name="responsive"></a>

## ウィンドウ幅

Core はウィンドウ本文に `container-type: inline-size` を設定します。520px や 480px を目安にコンテナクエリでパネルを縦に積み、ツールバーを整理します。デバイス全体に依存するシェルにはビューポートのメディアクエリを使います。[レスポンシブ実装例](../cookbook/responsive.md)を参照してください。

<a name="i18n"></a>

## 言語とテーマ

Layer の `i18n/locales/ja.json` と `en.json` に `apps.<appId>.*` のキーを揃えます。テンプレートでは `$t`、セットアップでは `useI18n().t` を使います。OS 設定からは `useWindowManager().setLocale` と `setTheme` を使い、実行時の表示とデスクトップストアを同期します。
