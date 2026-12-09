---
id: cookbook/intent-integration
title: Intent Integration & Custom URLs
description: Practical recipe for declaring IntentRule URL patterns, dispatching txun://docs/... links, receiving via useAppIntent, and launching from Terminal.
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
## 1. Declaring URL Patterns & File Rules

Declare `urlPatterns`, `extensions`, and `mimeTypes` inside `AppMeta.intents`. Scoped URL patterns keep custom internal schemes isolated from the standard HTTP(S) Browser:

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
## 2. Dispatching & Receiving Intents

Dispatch with `useIntent(sourceWindowId).dispatchIntent()` and receive with `useAppIntent(windowId, receiver)`. Internal `txun://` URLs stay inside the OS and are never forwarded to external websites:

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
## 3. Opening Docs from Terminal

Launch or focus Developer Docs at any page and heading directly from TxunOS Terminal:

```bash title="Run inside TxunOS Terminal"
intent open txun://docs/guide/getting-started#doc-structure
intent open txun://docs/api/intent#url-patterns
```

See the [Intent API Reference](../api/intent.md#url-patterns) for full matching rules.
