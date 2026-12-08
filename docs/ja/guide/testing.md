---
title: "テストと CI"
description: "リポジトリの検査コマンドと開発規約を確認します。"
order: 60
---

# テストと CI

<a name="checks"></a>

## ローカルの検査

ルートで lint、Nuxt の型チェック、Vitest の各プロジェクトを実行します。純粋なロジックは `test/unit`、Nuxt に依存するコンポーネントと Composables は `test/nuxt` に配置します。Service Worker、ストレージ、レスポンシブ表示は本番ビルドを Chromium で確認します。

```bash
npm run lint
npm run typecheck
npm run test:unit -- --run
npm run test:nuxt -- --run
npm run docs:verify
npm run pack:workspaces
```

<a name="conventions"></a>

## 開発規約

型は型専用のインポートを使い、公開関数とストアアクションの戻り値型を明記します。配列参照にガードを入れ、unknown は型を絞り込みます。ブラウザ I/O は担当するホストまたはアプリ Layer、ウィンドウ座標の純粋な演算はユーティリティ、共有状態は Pinia で管理します。公開宣言には日本語 TSDoc を付け、振る舞いを変更したら対応する日英文書を更新します。
