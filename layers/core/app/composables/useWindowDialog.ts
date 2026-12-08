import { useWindowDialogStore } from '../stores/window-dialog'
import type { WindowConfirmOptions, WindowDialogOptions, WindowPromptOptions } from '../stores/window-dialog'

export type { WindowConfirmOptions, WindowDialogOptions, WindowPromptOptions }

/** TxunOS ウィンドウに紐づく非同期ダイアログ API。 */
export interface WindowDialogApi {
  prompt: (options?: WindowPromptOptions) => Promise<string | null>
  confirm: (options?: WindowConfirmOptions) => Promise<boolean>
  alert: (options?: WindowDialogOptions) => Promise<void>
}

/**
 * 共通ダイアログを開く。呼び出しごとに所有ウィンドウを上書きできる。
 * ウィンドウ ID を省略した要求はデスクトップ全体に属する。
 */
export function useWindowDialog(windowId?: string): WindowDialogApi {
  const store = useWindowDialogStore()
  return {
    prompt: (options = {}) => store.prompt({ ...options, windowId: options.windowId ?? windowId }),
    confirm: (options = {}) => store.confirm({ ...options, windowId: options.windowId ?? windowId }),
    alert: (options = {}) => store.alert({ ...options, windowId: options.windowId ?? windowId })
  }
}
