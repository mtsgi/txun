import type { IntentRule } from '@txun/core/intent'

// #region intent-rule-declaration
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
// #endregion intent-rule-declaration

// #region intent-dispatch-and-receive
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
// #endregion intent-dispatch-and-receive
