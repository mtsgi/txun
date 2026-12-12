import { defineStore } from 'pinia'
import { computed, onScopeDispose, shallowReactive, watch } from 'vue'
import { useDesktopStore } from './desktop'
import type { FileDialogRequestOptions, FileDialogOutcome } from '../contracts/file-dialog'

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

/** A dialog with explicitly named actions and a cancel button. */
export interface WindowChoiceOptions extends WindowDialogOptions {
  cancelLabel?: string
  choices: readonly { id: string, label: string, destructive?: boolean }[]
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
    | { id: number, kind: 'choice', options: WindowChoiceOptions }

type FileRequest = { id: number, kind: 'file', windowId: string, file: FileDialogRequestOptions }
type DialogRequest = WindowDialogRequest | FileRequest
type DialogResult = string | boolean | FileDialogOutcome

/** 未入力と、呼び出し元が指定した入力エラー。 */
export type WindowPromptError = 'required' | { message: string }

interface PendingDialog {
  request: DialogRequest
  settle: (result?: DialogResult) => void
}

interface OwnerDialogs {
  stack: PendingDialog[]
  waiting: PendingDialog[]
}

/** 所有者ごとの通常要求と、表示中の要求に重ねる子要求を管理する。 */
export const useWindowDialogStore = defineStore('window-dialog', () => {
  const desktop = useDesktopStore()
  const owners = shallowReactive(new Map<string | undefined, OwnerDialogs>())
  let nextId = 0

  /** 所有者が表示するモーダルを背面から順に返す。 */
  function stackFor(windowId?: string): DialogRequest[] {
    return owners.get(windowId)?.stack.map(entry => entry.request) ?? []
  }

  /** 所有者の最前面の要求を取得する。 */
  function activeFor(windowId?: string): DialogRequest | undefined {
    return owners.get(windowId)?.stack.at(-1)?.request
  }

  const active = computed(() => {
    const request = activeFor()
    return request?.kind === 'file' ? undefined : request
  })

  function enqueue(request: DialogRequest, settle: PendingDialog['settle'], parentId?: number): void {
    const owner = request.kind === 'file' ? request.windowId : request.options.windowId
    const current = owners.get(owner)
    if ((owner !== undefined && !desktop.getWindowById(owner))
      || (parentId !== undefined && current?.stack.at(-1)?.request.id !== parentId)) {
      settle()
      return
    }
    const item = { request, settle }
    if (!current) owners.set(owner, { stack: [item], waiting: [] })
    else if (parentId !== undefined) owners.set(owner, { ...current, stack: [...current.stack, item] })
    else owners.set(owner, { ...current, waiting: [...current.waiting, item] })
  }

  /** 入力要求を登録し、キャンセル時は null を返す。 */
  function prompt(options: WindowPromptOptions, parentId?: number): Promise<string | null> {
    return new Promise(resolve => enqueue(
      { id: ++nextId, kind: 'prompt', options: { ...options } },
      result => resolve(typeof result === 'string' ? result : null), parentId
    ))
  }

  /** 確認要求を登録し、確定した場合だけ true を返す。 */
  function confirm(options: WindowConfirmOptions, parentId?: number): Promise<boolean> {
    return new Promise(resolve => enqueue(
      { id: ++nextId, kind: 'confirm', options: { ...options } },
      result => resolve(result === true), parentId
    ))
  }

  /** 通知の表示を登録し、閉じられるまで待つ。 */
  function alert(options: WindowDialogOptions): Promise<void> {
    return new Promise(resolve => enqueue({ id: ++nextId, kind: 'alert', options: { ...options } }, () => resolve()))
  }

  function choose(options: WindowChoiceOptions): Promise<string | null> {
    return new Promise(resolve => enqueue(
      { id: ++nextId, kind: 'choice', options: { ...options } },
      result => resolve(typeof result === 'string' ? result : null)
    ))
  }

  /** ファイル要求を同じ所有者の通常キューに追加する。 */
  function requestFile(windowId: string, file: FileDialogRequestOptions): Promise<FileDialogOutcome> {
    return new Promise(resolve => enqueue({ id: ++nextId, kind: 'file', windowId, file }, (result) => {
      resolve(typeof result === 'object' ? result : null)
    }))
  }

  function findActive(id: number) {
    for (const [owner, current] of owners) {
      const item = current.stack.at(-1)
      if (item?.request.id === id) return { owner, current, item }
    }
  }

  function finish(id: number, result?: DialogResult): void {
    const match = findActive(id)
    if (!match) return
    const { owner, current, item } = match
    if (current.stack.length > 1) owners.set(owner, { ...current, stack: current.stack.slice(0, -1) })
    else if (current.waiting[0]) owners.set(owner, { stack: [current.waiting[0]], waiting: current.waiting.slice(1) })
    else owners.delete(owner)
    item.settle(result)
  }

  /** ファイル要求の表示中にだけ選択結果を返す。 */
  function finishFile(id: number, result: FileDialogOutcome): void {
    if (findActive(id)?.item.request.kind === 'file') finish(id, result)
  }

  /** 表示中の共通ダイアログの入力を検証して確定する。 */
  function submit(id: number, value = ''): WindowPromptError | undefined {
    const request = findActive(id)?.item.request
    if (!request || request.kind === 'file') return
    if (request.kind === 'choice') {
      if (request.options.choices.some(choice => choice.id === value)) finish(id, value)
    } else if (request.kind === 'prompt') {
      if (!request.options.allowEmpty && !value.trim()) return 'required'
      const message = request.options.validate?.(value)
      if (message) return { message }
      finish(id, value)
    } else {
      finish(id, true)
    }
  }

  /** 所有者の最前面にある要求をキャンセルする。 */
  function cancel(id: number): void {
    finish(id)
  }

  function cancelOwner(owner: string | undefined, requests: OwnerDialogs): void {
    owners.delete(owner)
    for (const item of [...requests.stack].reverse().concat(requests.waiting)) item.settle()
  }

  watch(() => desktop.windows.map(window => window.id), (ids) => {
    const open = new Set(ids)
    for (const [owner, requests] of owners) {
      if (owner !== undefined && !open.has(owner)) cancelOwner(owner, requests)
    }
  }, { flush: 'sync' })

  onScopeDispose(() => {
    for (const [owner, requests] of owners) cancelOwner(owner, requests)
  })

  return { active, activeFor, stackFor, prompt, confirm, alert, choose, requestFile, finishFile, submit, cancel }
})
