import { useDesktopStore } from '../stores/desktop'
import { useFileSystemStore } from '../stores/filesystem'
import { IntentSourceClosed, useIntentStore } from '../stores/intent'
import {
  defaultIntentKey, intentFormatLabel, intentKeyId, intentKeys, preferredIntentCandidate, resolveIntentCandidates
} from '../utils/intent'
import type {
  Intent, IntentAction, IntentCandidate, IntentData, IntentDefault, IntentDispatchResult, IntentItemResult, IntentKey
} from '../utils/intent'
import { basenameFsPath } from '../utils/filesystem-path'

/** 選択元と、通常または明示的なアプリ起動方法。 */
export interface IntentDispatchOptions {
  sourceWindowId?: string
  chooseApp?: boolean
  appId?: string
}

type Target = { index: number, data: IntentData, candidate: IntentCandidate, preference?: IntentDefault }
type ChoiceTarget = {
  index: number
  data: IntentData
  candidates: IntentCandidate[]
  key: IntentKey
}

function dataLabel(data: IntentData): string {
  switch (data.kind) {
    case 'file':
    case 'directory': return basenameFsPath(data.ref.path) || data.ref.path
    case 'url': return data.url
    case 'text': return data.text.slice(0, 80)
  }
}

/** 候補検索と、アプリ選択を含む Intent 起動を提供する。 */
export function useIntent(sourceWindowId?: string) {
  const desktop = useDesktopStore()
  const filesystem = useFileSystemStore()
  const broker = useIntentStore()

  /** メタデータが揃っている対象から対応アプリとその他のアプリを検索する。 */
  function resolveCandidates(action: IntentAction, data: IntentData): IntentCandidate[] {
    return resolveIntentCandidates(desktop.apps, intentKeys(action, data))
  }

  /** 利用可能な参照を解決し、選択を確定してから受信アプリへ配送する。 */
  async function dispatchIntent(intent: Intent, options: IntentDispatchOptions = {}): Promise<IntentDispatchResult> {
    const { appId, chooseApp } = options
    const source = options.sourceWindowId ?? sourceWindowId
    const startDesktop = desktop.activeVirtualDesktopId
    const cancelled = (): IntentDispatchResult => ({
      status: 'cancelled',
      items: snapshot.items.map((_, index) => ({ index, status: 'cancelled' }))
    })
    const sourceOpen = (): boolean => source === undefined || Boolean(desktop.getWindowById(source))
    const snapshot: Intent = {
      action: intent.action,
      items: intent.items.map(data => 'ref' in data ? { ...data, ref: { ...data.ref } } : { ...data })
    }
    if (!sourceOpen()) return cancelled()
    if (!snapshot.items.length) return { status: 'no-candidate', items: [] }

    let preferenceError: unknown
    await broker.initialize().catch((error: unknown) => {
      preferenceError = error
    })
    if (snapshot.items.some(data => 'ref' in data) && !filesystem.isRestored) await filesystem.restoreMounts()
    const defaults = broker.preferences.defaults
    const scope = broker.preferences.scope
    const outcomes: IntentItemResult[] = []
    const targets: Target[] = []
    const choices = new Map<string, ChoiceTarget[]>()
    const staged = new Map<string, IntentDefault>()

    for (const [index, item] of snapshot.items.entries()) {
      if (!sourceOpen()) return cancelled()
      let data = item
      try {
        if ('ref' in item) {
          const entry = await filesystem.stat(item.ref)
          if (entry.kind !== item.kind) throw new Error('Intent target changed kind')
          const ref = { mountId: item.ref.mountId, path: entry.path }
          data = item.kind === 'file' ? { kind: 'file', ref, mime: entry.mime || item.mime } : { kind: 'directory', ref }
        }
      } catch (error) {
        outcomes.push({ index, status: 'failed', error })
        continue
      }

      const keys = intentKeys(snapshot.action, data)
      const candidates = resolveIntentCandidates(desktop.apps, keys)
      const candidate = appId !== undefined
        ? candidates.find(entry => entry.app.id === appId)
        : chooseApp ? undefined : preferredIntentCandidate(candidates, keys, defaults)
      if (candidate) {
        targets.push({ index, data, candidate })
      } else if (!candidates.length || appId !== undefined) {
        outcomes.push({ index, status: 'no-candidate' })
      } else {
        const key = defaultIntentKey(keys, candidates, defaults)
        if (!key) {
          outcomes.push({ index, status: 'no-candidate' })
          continue
        }
        const keyId = intentKeyId(key)
        const target = { index, data, candidates, key }
        const group = choices.get(keyId)
        if (group) group.push(target)
        else choices.set(keyId, [target])
      }
    }

    const autoResolved = targets.slice()
    for (const group of choices.values()) {
      const first = group[0]
      if (!first) continue
      const candidates = first.candidates.map(candidate => ({
        ...candidate,
        specificity: Math.min(...group.map(item => item.candidates.find(c => c.app.id === candidate.app.id)?.specificity ?? 0))
      }))
      const selection = await broker.choose({
        sourceWindowId: source,
        label: [intentFormatLabel(first.key), ...group.map(item => dataLabel(item.data))].filter(Boolean).join('\n'),
        candidates
      })
      if (!selection || !sourceOpen()) return cancelled()

      for (const entry of group) {
        const candidate = entry.candidates.find(candidate => candidate.app.id === selection.appId)
        if (candidate) {
          targets.push({
            index: entry.index,
            data: entry.data,
            candidate,
            preference: selection.always ? { key: entry.key, appId: selection.appId } : undefined
          })
        }
      }
      if (selection.always) staged.set(intentKeyId(first.key), { key: first.key, appId: selection.appId })
    }
    if (!appId && staged.size) {
      for (const entry of autoResolved) {
        const keys = intentKeys(snapshot.action, entry.data)
        const candidate = preferredIntentCandidate(resolveCandidates(snapshot.action, entry.data), keys, [...staged.values(), ...defaults])
        if (candidate) entry.candidate = candidate
      }
    }
    if (!sourceOpen()) return cancelled()

    const groups: Target[][] = []
    const batches = new Map<string, Target[]>()
    for (const target of targets.sort((a, b) => a.index - b.index)) {
      const { app, rule } = target.candidate
      const batchKey = JSON.stringify([app.id, rule.window])
      const batch = rule.batch ? batches.get(batchKey) : undefined
      if (batch) batch.push(target)
      else {
        const group = [target]
        groups.push(group)
        if (rule.batch) batches.set(batchKey, group)
      }
    }

    const saved = new Map<string, IntentDefault>()
    await Promise.all(groups.map(async (group) => {
      const first = group[0]
      if (!first) return
      const { app, rule } = first.candidate
      try {
        if (!desktop.apps.some(entry => entry.id === app.id)) throw new Error('Intent app is unavailable')
        const origin = desktop.virtualDesktops.some(d => d.id === startDesktop) ? startDesktop : desktop.activeVirtualDesktopId
        const existing = rule.window === 'reuse'
          ? desktop.windows.filter(w => w.appId === app.id && (scope === 'all' || w.virtualDesktopId === origin))
              .reduce<typeof desktop.windows[number] | undefined>((latest, w) => !latest || w.zIndex > latest.zIndex ? w : latest, undefined)
          : undefined
        desktop.switchVirtualDesktop(existing?.virtualDesktopId ?? origin)
        const id = existing?.id ?? desktop.openWindow(app, undefined, true)
        if (existing) desktop.restoreWindow(id)
        const windowId = await broker.deliver(id, { action: snapshot.action, items: group.map(target => target.data) }, source)
        for (const entry of group) {
          outcomes.push({ index: entry.index, status: 'delivered', appId: app.id, windowId })
          if (entry.preference) saved.set(intentKeyId(entry.preference.key), entry.preference)
        }
      } catch (error) {
        for (const entry of group) {
          outcomes.push(error instanceof IntentSourceClosed
            ? { index: entry.index, status: 'cancelled' }
            : { index: entry.index, status: 'failed', error })
        }
      }
    }))
    if (saved.size) {
      await broker.setDefaults([...saved.values()]).catch((error: unknown) => {
        preferenceError = error
      })
    }
    outcomes.sort((a, b) => a.index - b.index)
    const status = outcomes.some(entry => entry.status === 'failed')
      ? 'failed'
      : outcomes.some(entry => entry.status === 'no-candidate')
        ? 'no-candidate'
        : outcomes.some(entry => entry.status === 'cancelled') ? 'cancelled' : 'delivered'
    return { status, items: outcomes, preferenceError }
  }

  return { resolveCandidates, dispatchIntent }
}
