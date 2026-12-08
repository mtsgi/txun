import { onMounted, onScopeDispose } from 'vue'
import { useIntentStore } from '../stores/intent'
import type { IntentReceiver } from '../stores/intent'

/** アプリのセットアップから登録するウィンドウ専用の受信口。 */
export function useAppIntent(windowId: string, receive: IntentReceiver, ready?: () => Promise<unknown>): void {
  const broker = useIntentStore()
  const { t } = useI18n()
  const { notify } = useDesktopNotification()
  let disposed = false
  let detach: (() => void) | undefined
  onScopeDispose(() => {
    disposed = true
    detach?.()
  })
  onMounted(async () => {
    await ready?.()
    if (disposed) return
    detach = broker.attach(windowId, async (intent, signal) => {
      try {
        await receive(intent, signal)
      } catch {
        if (!signal.aborted) notify(t('core.desktop.intent.failed'), { type: 'error' })
      }
    })
  })
}
