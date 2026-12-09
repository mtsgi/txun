---
id: api/intent
title: Intent システム
description: ファイル・テキスト・URL・カスタムスキーム（txun://docs/...）をアプリ間で配送する useIntent・useAppIntent・IntentRule の API リファレンス。
section: api
order: 4
apiGroup: intent
keywords:
  - useIntent
  - useAppIntent
  - useIntentStore
  - IntentRule
  - IntentUrlCondition
  - txun://docs
---

<a id="url-patterns"></a>
## 汎用 URL 条件と優先順位

`IntentRule` はファイル名・拡張子・MIME タイプに加えて、`urls`（`IntentUrlCondition[]`）で URL のスキーム・ホスト・パス接頭辞を宣言できます。パス接頭辞にはホストが必要で、セグメント境界で照合します。

- `Browser` は既存の HTTP(S) URL 関連付けで、通常の Web URL を扱います。
- `Developer Docs` は `{ scheme: 'txun', host: 'docs' }` を宣言し、`txun://docs/<page-id>#<anchor>` を既存の `open` Action・`url` データで受信します。
- URL パターンを明示宣言したアプリは一致しないスキーム・ホストの候補に含まれないため、対象 Layer 未導入時や不正 URL 時も誤って Browser へ配送されず安全に `no-candidate` となります。

<a id="receiving-intents"></a>
## Intent の受信とウィンドウライフサイクル

受信アプリはコンポーネントの `<script setup>` で `useAppIntent(props.windowId, receiver)` を呼び出します。ウィンドウが閉じられると第 2 引数の `AbortSignal` が自動中断され、未処理キューも安全に解放されます。

実装例は [Intent 連携クックブック](../cookbook/intent-integration.md#declaring-rules) を参照してください。
