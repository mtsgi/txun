---
title: "Workspace と Layer"
description: "Nuxt ホスト、Core、アプリ、ドキュメントの構成を把握します。"
order: 30
---

# Workspace と Layer

<a name="layers"></a>

## ホストと Layer

ルートのホストは `layers/core` と各ビルトインアプリ Layer を extends します。Core の app ディレクトリにはデスクトップコンポーネント、Composables、Stores、ユーティリティを置きます。各アプリ Layer は登録プラグイン、グローバルアプリコンポーネント、i18n メッセージを持ちます。Nuxt が Layer を統合して自動インポートを準備します。

<a name="workspaces"></a>

## Workspace と配布

npm Workspaces はモノレポの開発時に Layer をリンクします。Layer パッケージの peerDependencies にホストの要件を指定し、`files` にソースアセットを含めます。生成物が必要な場合は専用ディレクトリを指定します。外部ホストでは Layer のパッケージ名を指定します。[アプリ Layer の配布](app-layer.md#distribution)を参照してください。

<a name="docs"></a>

## ドキュメントの構成

両方のビューアが同じページ ID、API 契約、検索データを使用します。デスクトップ側はウィンドウとローカル保存、Web 側はルート・静的 HTML・ページメタデータを提供します。[運用ガイド](maintenance.md)を参照してください。
