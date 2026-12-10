---
id: guide/getting-started
title: はじめに
description: TxunOS の全体像、独立 Nuxt Layers 構成、開発者ドキュメントの構成と読み方を紹介します。
section: guide
order: 1
keywords:
  - txunos
  - getting started
  - overview
  - 概要
  - 開発者ドキュメント
---

TxunOS は **Nuxt 4（SPA）** と **Nuxt UI v4** で構築されたブラウザデスクトップ環境です。OS 基盤となる `@txun/core` と、必要なアプリだけを選んで `extends` できる独立 Nuxt Layer パッケージ群で構成されています。

> [!NOTE]
> このドキュメントは TxunOS 内の **Developer Docs** アプリと独立外部サイトの両方から同じ Markdown 原本・自動生成 API データ・全文検索インデックスで閲覧できます。

<a id="what-you-can-build"></a>
## TxunOS で作れるもの

- ドラッグ・リサイズ・8 方向スナップに対応したデスクトップウィンドウ上で動作する独立アプリ Layer
- OPFS 内蔵ドライブと File System Access API 外部マウントを透過的に扱うファイル操作アプリ（[`FileRef`](../api/filesystem.md#fileref-model)）
- ファイル・テキスト・URL・カスタムスキーム（`txun://docs/...` など）をアプリ間でやり取りする [Intent システム](../api/intent.md#url-patterns)
- `@nuxtjs/i18n` と Nuxt UI デザイントークン、コンテナクエリ（`@container`）に対応した多言語・レスポンシブ UI

<a id="doc-structure"></a>
## ドキュメントの 3 部構成

1. **ガイド**: [環境構築](./setup.md#installation)、[Nuxt Layers / npm Workspaces](./layers-workspaces.md#layer-anatomy)、[アーキテクチャ](./architecture.md#core-shell)、[アプリ作成・登録・配布](./app-development.md#register-app)、[UI/UX](./ui-ux.md#container-queries)、[i18n](./i18n.md#locale-merging)、[テスト・CI](./testing-ci.md#commands)、[開発規約](./conventions.md#typescript-rules)
2. **API リファレンス**: TypeScript 型定義・TSDoc・Vue SFC から自動生成した公開 API 仕様（[API リファレンス概要](../api/overview.md#api-surface)）
3. **クックブック**: コンパイル検証済みの実例集（[最小アプリ](../cookbook/minimal-app.md#registration)、[ファイル操作](../cookbook/file-operations.md#open-and-read)、[Intent 連携](../cookbook/intent-integration.md#declaring-rules)、[状態永続化](../cookbook/state-persistence.md#storage-composable)、[共通 UI](../cookbook/common-ui.md#dialogs-and-toast)、[多言語・レスポンシブ](../cookbook/i18n-responsive.md#responsive-component)）

<a id="quick-navigation"></a>
## 次のステップ

- 初めてリポジトリを触る方は [環境構築](./setup.md#installation) へ進んでください。
- すぐに独自アプリ Layer を作ってみたい方は [最小アプリの作成](../cookbook/minimal-app.md#registration) から始められます。
- OS 内の Terminal からは `intent open txun://docs/guide/setup#installation` のように任意のページ・見出しを直接開けます。

- [テキストエディターで文書を編集・復元する](./text-editor.md#editing)。
