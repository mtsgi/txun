---
id: cookbook/intent-integration
title: Intent 送受信とカスタム URL
description: IntentRule の宣言、txun://docs/... への配送、useAppIntent によるウィンドウ受信と Terminal 連携の実践レシピです。
section: cookbook
order: 3
keywords:
  - cookbook
  - intent
  - useIntent
  - useAppIntent
  - txun://docs
  - urlPatterns
---

<a id="declaring-rules"></a>
## 1. URL パターン・ファイル形式の宣言

`AppMeta.intents` に `urlPatterns` や `extensions` / `mimeTypes` を宣言します。URL パターンは通常の HTTP(S) を扱う Browser と明確に分離されます。

```ts title="intent-rules.ts" sample="intent-rule-declaration"
/** カスタム URL パターンおよびファイル拡張子を宣言する IntentRule 例。 */
export const myDocsIntentRules: readonly IntentRule[] = [
  {
    actions: ['open', 'view'],
    kind: 'url',
    urlPatterns: [
      { scheme: 'txun', host: 'docs' }
    ],
    window: 'reuse'
  },
  {
    actions: ['open', 'edit'],
    kind: 'file',
    extensions: ['md', 'txt'],
    mimeTypes: ['text/markdown', 'text/plain'],
    window: 'reuse',
    batch: true
  }
]
```

<a id="dispatch-and-receive"></a>
## 2. Intent の送信とウィンドウ内受信

送信側は `useIntent(sourceWindowId).dispatchIntent()`、受信側は `useAppIntent(windowId, receiver)` を使用します。内部 URL（`txun://...`）は外部サイトへ送信せず OS 内アプリ間配送で完結させます。

```ts title="intent-integration.ts" sample="intent-dispatch-and-receive"
/** 他アプリから Developer Docs を特定ページ・見出しで開く送信例。 */
export async function openIntentDocsPage(sourceWindowId: string): Promise<void> {
  const { dispatchIntent } = useIntent(sourceWindowId)
  await dispatchIntent({
    action: 'open',
    items: [
      { kind: 'url', url: 'txun://docs/api/intent#useintent' }
    ]
  })
}

/** ウィンドウ内で Intent を安全に受信するセットアップ例。 */
export function bindIntentReceiver(windowId: string, onOpenUrl: (url: string) => void): void {
  useAppIntent(windowId, ({ items }, signal) => {
    for (const item of items) {
      if (signal.aborted) return
      if (item.kind === 'url') {
        onOpenUrl(item.url)
      }
    }
  })
}
```

<a id="terminal-usage"></a>
## 3. Terminal からの呼び出し

TxunOS の Terminal アプリからは `intent` コマンドで任意のドキュメントページ・見出しを直接開けます。

```bash title="TxunOS Terminal での実行例"
intent open txun://docs/guide/getting-started#doc-structure
intent open txun://docs/api/intent#url-patterns
```

仕様の詳細は [Intent API リファレンス](../api/intent.md#url-patterns) を参照してください。
