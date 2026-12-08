import { defineStore } from 'pinia'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { useDesktopStore } from './desktop'

/** ウィンドウダイアログの所有者と表示内容。 */
export interface WindowDialogOptions {
  windowId?: string
  title?: string
  description?: string
  confirmLabel?: string
}

/** 確認ダイアログの操作ラベルと危険色の指定。 */
export interface WindowConfirmOptions extends WindowDialogOptions {
  cancelLabel?: string
  destructive?: boolean
}

/** 文字列入力と同期バリデーションの指定。 */
export interface WindowPromptOptions extends WindowDialogOptions {
  cancelLabel?: string
  inputLabel?: string
  initialValue?: string
  placeholder?: string
  allowEmpty?: boolean
  /** 無効な入力には表示するエラーメッセージを返す。 */
  validate?: (value: string) => string | undefined
}

/** 表示中の要求に対応する種類ごとのオプション。 */
export type WindowDialogRequest
  = | { id: number, kind: 'prompt', options: WindowPromptOptions }
    | { id: number, kind: 'confirm', options: WindowConfirmOptions }
    | { id: number, kind: 'alert', options: WindowDialogOptions }

/** 未入力と、呼び出し元が指定した入力エラー。 */
export type WindowPromptError = 'required' | { message: string }

/** 要求と、その要求だけを解決するコールバック。 */
type PendingDialog = {
  request: WindowDialogRequest
  settle: (result?: string | boolean) => void
}

/** ウィンドウごとの要求を受け付け、デスクトップ全体で到着順に表示する。 */
export const useWindowDialogStore = defineStore('window-dialog', () => {
  const desktop = useDesktopStore()
  const queue = shallowRef<PendingDialog[]>([])
  const active = computed(() => queue.value[0]?.request)
  let nextId = 0

  function enqueue(request: WindowDialogRequest, settle: PendingDialog['settle']): void {
    const windowId = request.options.windowId
    if (windowId !== undefined && !desktop.getWindowById(windowId)) {
      settle()
      return
    }
    queue.value = [...queue.value, { request, settle }]
  }

  /** 入力要求を登録し、キャンセル時は null を返す。 */
  function prompt(options: WindowPromptOptions): Promise<string | null> {
    return new Promise(resolve => enqueue(
      { id: ++nextId, kind: 'prompt', options: { ...options } },
      result => resolve(typeof result === 'string' ? result : null)
    ))
  }

  /** 確認要求を登録し、確定した場合だけ true を返す。 */
  function confirm(options: WindowConfirmOptions): Promise<boolean> {
    return new Promise(resolve => enqueue(
      { id: ++nextId, kind: 'confirm', options: { ...options } },
      result => resolve(result === true)
    ))
  }

  /** 通知の表示を登録し、閉じられるまで待つ。 */
  function alert(options: WindowDialogOptions): Promise<void> {
    return new Promise(resolve => enqueue({ id: ++nextId, kind: 'alert', options: { ...options } }, () => resolve()))
  }

  function finish(id: number, result?: string | boolean): void {
    const first = queue.value[0]
    if (first?.request.id !== id) return
    queue.value = queue.value.slice(1)
    first.settle(result)
  }

  /** 表示中の要求を検証して確定する。古い要求への操作は無視する。 */
  function submit(id: number, value = ''): WindowPromptError | undefined {
    const request = active.value
    if (request?.id !== id) return
    if (request.kind === 'prompt') {
      if (!request.options.allowEmpty && !value.trim()) return 'required'
      const message = request.options.validate?.(value)
      if (message) return { message }
      finish(id, value)
    } else {
      finish(id, true)
    }
  }

  /** 表示中のダイアログをキャンセルする。 */
  function cancel(id: number): void {
    finish(id)
  }

  watch(() => desktop.windows.map(window => window.id), (ids) => {
    const closed = queue.value.filter(({ request: { options: { windowId } } }) =>
      windowId !== undefined && !ids.includes(windowId))
    if (!closed.length) return
    queue.value = queue.value.filter(item => !closed.includes(item))
    for (const item of closed) item.settle()
  }, { flush: 'sync' })

  onScopeDispose(() => {
    for (const item of queue.value) item.settle()
    queue.value = []
  })

  return { active, prompt, confirm, alert, submit, cancel }
})
