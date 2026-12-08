import { defineStore } from 'pinia'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import type { Intent, IntentCandidate, IntentDefault } from '../utils/intent'
import { intentKeyId } from '../utils/intent'
import { loadFilesystemState, updateFilesystemState } from '../utils/filesystem-storage'
import { useDesktopStore } from './desktop'

const SETTINGS_KEY = 'intent-preferences'
const READY_TIMEOUT_MS = 30000

/** 配送前に呼び出し元が閉じられたことを表す。 */
export class IntentSourceClosed extends Error {}

/** 既存のウィンドウを探索する範囲。 */
export type IntentReuseScope = 'current' | 'all'

/** 利用者が管理する関連付けと再利用範囲。 */
export interface IntentPreferences {
  defaults: IntentDefault[]
  scope: IntentReuseScope
}

/** 選択ダイアログに表示する固定の対象と候補。 */
export interface IntentChoice {
  sourceWindowId?: string
  label: string
  candidates: readonly IntentCandidate[]
  mode?: 'settings'
}

/** 選択したアプリと既定化の指定。 */
export interface IntentSelection {
  appId: string
  always: boolean
}

/** ウィンドウ単位の受信処理。中断シグナルはウィンドウ終了時に送る。 */
export type IntentReceiver = (intent: Intent, signal: AbortSignal) => void | Promise<void>

type Delivery = {
  intent: Intent
  sourceWindowId?: string
  resolve: (windowId: string) => void
  reject: (error: unknown) => void
}

type Inbox = {
  queue: Delivery[]
  abort: AbortController
  receive?: IntentReceiver
  running: boolean
  timeout?: ReturnType<typeof setTimeout>
}

type PendingChoice = {
  request: IntentChoice & { id: number }
  settle: (selection?: IntentSelection) => void
}

const emptyPreferences = (): IntentPreferences => ({ defaults: [], scope: 'current' })

/** デスクトップごとの Intent 設定、選択と配送ライフサイクル。 */
export const useIntentStore = defineStore('intent', () => {
  const desktop = useDesktopStore()
  const preferences = shallowRef<IntentPreferences>(emptyPreferences())
  const choices = shallowRef<PendingChoice[]>([])
  const activeChoice = computed(() => choices.value[0]?.request)
  const inboxes = new Map<string, Inbox>()
  let nextChoice = 0
  let initialized: Promise<void> | undefined
  let writes: Promise<unknown> = Promise.resolve()

  /** 初回の設定読み込みを共有し、失敗時は次回再試行する。 */
  function initialize(): Promise<void> {
    return initialized ??= loadFilesystemState<IntentPreferences>(SETTINGS_KEY).then((saved) => {
      if (saved) preferences.value = saved
    }).catch((error: unknown) => {
      initialized = undefined
      throw error
    })
  }

  function update(updater: (previous: IntentPreferences) => IntentPreferences): Promise<void> {
    const operation = writes.then(async () => {
      await initialize()
      preferences.value = await updateFilesystemState<IntentPreferences>(SETTINGS_KEY, previous => updater(previous ?? emptyPreferences()))
    })
    writes = operation.catch(() => {})
    return operation
  }

  /** 渡されたキーだけを置き換える。 */
  function setDefaults(defaults: readonly IntentDefault[]): Promise<void> {
    const keys = new Set(defaults.map(entry => intentKeyId(entry.key)))
    return update(previous => ({
      ...previous,
      defaults: [...previous.defaults.filter(entry => !keys.has(intentKeyId(entry.key))), ...defaults]
    }))
  }

  /** 指定キーまたは全関連付けをリセットする。 */
  function resetDefaults(keyId?: string): Promise<void> {
    return update(previous => ({
      ...previous,
      defaults: keyId === undefined ? [] : previous.defaults.filter(entry => intentKeyId(entry.key) !== keyId)
    }))
  }

  /** ウィンドウ再利用範囲を永続化する。 */
  function setScope(scope: IntentReuseScope): Promise<void> {
    return update(previous => ({ ...previous, scope }))
  }

  /** 選択要求を発行する。同時に表示するダイアログは一つ。 */
  function choose(choice: IntentChoice): Promise<IntentSelection | undefined> {
    if (choice.sourceWindowId && !desktop.getWindowById(choice.sourceWindowId)) return Promise.resolve(undefined)
    return new Promise((settle) => {
      choices.value = [...choices.value, { request: { ...choice, id: ++nextChoice }, settle }]
    })
  }

  /** 表示中の選択要求だけを確定またはキャンセルする。 */
  function finishChoice(id: number, selection?: IntentSelection): void {
    const entry = choices.value[0]
    if (entry?.request.id !== id) return
    if (selection && !entry.request.candidates.some(candidate => candidate.app.id === selection.appId)) return
    choices.value = choices.value.slice(1)
    entry.settle(selection)
  }

  function closeInbox(id: string, error: Error): void {
    const inbox = inboxes.get(id)
    if (!inbox) return
    inboxes.delete(id)
    clearTimeout(inbox.timeout)
    inbox.abort.abort(error)
    for (const delivery of inbox.queue.splice(0)) delivery.reject(error)
  }

  function getInbox(id: string): Inbox {
    let inbox = inboxes.get(id)
    if (!inbox) {
      inbox = { queue: [], abort: new AbortController(), running: false }
      inboxes.set(id, inbox)
    }
    return inbox
  }

  async function drain(id: string, inbox: Inbox): Promise<void> {
    if (inbox.running) return
    inbox.running = true
    try {
      while (inbox.receive && !inbox.abort.signal.aborted) {
        const delivery = inbox.queue.shift()
        if (!delivery) break
        try {
          const completion = inbox.receive(delivery.intent, inbox.abort.signal)
          delivery.resolve(id)
          await completion
        } catch (error) {
          delivery.reject(error)
        }
      }
    } finally {
      inbox.running = false
    }
  }

  /** 指定ウィンドウの準備完了まで内容を保持し、順番に配送する。 */
  function deliver(id: string, intent: Intent, sourceWindowId?: string): Promise<string> {
    if (sourceWindowId && !desktop.getWindowById(sourceWindowId)) {
      return Promise.reject(new IntentSourceClosed('Intent source window closed'))
    }
    if (!desktop.getWindowById(id)) return Promise.reject(new Error('Intent window closed'))
    const inbox = getInbox(id)
    return new Promise((resolve, reject) => {
      inbox.queue.push({ intent, sourceWindowId, resolve, reject })
      if (!inbox.receive && inbox.timeout === undefined) {
        inbox.timeout = setTimeout(() => closeInbox(id, new Error('Intent receiver did not become ready')), READY_TIMEOUT_MS)
      }
      void drain(id, inbox)
    })
  }

  /** 現在のマウントに受信口を結び付ける。 */
  function attach(id: string, receive: IntentReceiver): () => void {
    if (!desktop.getWindowById(id)) return () => {}
    const inbox = getInbox(id)
    if (inbox.receive) return () => {}
    clearTimeout(inbox.timeout)
    inbox.timeout = undefined
    inbox.receive = receive
    void drain(id, inbox)
    return () => {
      if (inboxes.get(id) === inbox) closeInbox(id, new Error('Intent receiver detached'))
    }
  }

  /** 起動時に配送待ちの Intent が存在するか。 */
  function hasPending(id: string): boolean {
    return Boolean(inboxes.get(id)?.queue.length)
  }

  watch(() => desktop.windows.map(window => window.id), (ids) => {
    const current = new Set(ids)
    for (const [id, inbox] of inboxes) {
      if (!current.has(id)) {
        closeInbox(id, new Error('Intent window closed'))
        continue
      }
      inbox.queue = inbox.queue.filter((delivery) => {
        if (!delivery.sourceWindowId || current.has(delivery.sourceWindowId)) return true
        delivery.reject(new IntentSourceClosed('Intent source window closed'))
        return false
      })
    }
    choices.value = choices.value.filter((entry) => {
      if (!entry.request.sourceWindowId || current.has(entry.request.sourceWindowId)) return true
      entry.settle()
      return false
    })
  }, { flush: 'sync' })

  onScopeDispose(() => {
    for (const id of inboxes.keys()) closeInbox(id, new Error('Intent store disposed'))
    for (const entry of choices.value) entry.settle()
    choices.value = []
  })

  return { preferences, initialize, setDefaults, resetDefaults, setScope, activeChoice, choose, finishChoice, deliver, attach, hasPending }
})
