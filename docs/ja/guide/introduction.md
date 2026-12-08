---
title: "はじめに"
description: "ブラウザデスクトップと Layer の責務を理解します。"
order: 10
---

# はじめに

<a name="architecture"></a>

## 設計思想

TxunOS は Nuxt 4 の SPA です。Core Layer がシェル、ウィンドウ管理、ランチャー、仮想デスクトップ、共通ダイアログ、状態管理を提供します。各ビルトインアプリが自身をデスクトップストアへ登録し、ホスト側が必要な Layer を Nuxt 設定で選択します。

<a name="browser"></a>

## ブラウザの境界

アプリはホストのブラウザコンテキストで実行され、オリジンを共有します。OPFS と IndexedDB はブラウザのストレージを使用し、外部ディレクトリとハードウェアへのアクセスにはブラウザが提供する権限が必要です。信頼できるコードを Layer として導入し、ウィンドウで表示とライフサイクルを管理します。[ファイルシステム](../api/filesystem.md)と[デバイス](../api/devices.md)を参照してください。

<a name="next"></a>

## 開発を始める

[環境構築](setup.md)を終えたら、[Workspace と Layer](architecture.md)を確認してください。
