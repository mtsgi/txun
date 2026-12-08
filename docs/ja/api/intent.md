---
title: "Intent の送受信"
description: "受信能力を宣言し、候補を解決してウィンドウにデータを配送します。"
order: 130
---

# Intent の送受信

<a name="registration"></a>

## 受信ルールを宣言する

`AppMeta.intents` に Action、項目種別、ウィンドウ方針を指定します。ファイル条件には名前、拡張子、MIME 型、優先度を使えます。ルールで一括配送も許可できます。URL 条件は `urls: [{ scheme, host?, pathPrefix? }]` です。スキームとホストは大文字小文字を区別しません。パス接頭辞にはホストが必要で、パスのセグメント境界で照合します。条件なしの URL ルールは従来の HTTP(S) 関連付けです。カスタムスキームは明示的な条件に一致する場合に配送されます。

<a name="dispatch"></a>

## 候補解決と送信

送信元で `useIntent(sourceWindowId)` を呼びます。`resolveCandidates` で登録された受信能力を確認します。`dispatchIntent` は最新のファイル情報と保存済み関連付けを確認し、必要に応じてユーザーに選択を求めます。入力順の結果 `no-candidate`、`cancelled`、`failed`、`delivered` を確認します。関連付け保存エラーは `preferenceError` で通知されます。

<a name="receive"></a>

## 受信とウィンドウ再利用

アプリのセットアップで `useAppIntent(windowId, receive, ready?)` を使います。任意の準備コールバックで初期化を待ち、非同期の結果を反映する前に受信時の AbortSignal を確認します。ユーザー設定に応じて、現在または別のデスクトップのウィンドウが再利用されます。送信成功は受信口への配送を示し、その後の表示や処理は受信側の責務です。

<a name="docs-url"></a>

## Developer Docs を開く

`txun://docs/api/filesystem#operations` のような URL 項目を Action `open` で送ります。Terminal では `intent open txun://docs/api/filesystem#operations` を実行します。ページ ID は言語を切り替えても同じです。ホストに Layer が必要です。HTTP(S) には通常の Browser 関連付けが適用されます。[完全な例](../cookbook/intents.md)を参照してください。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: intent -->
