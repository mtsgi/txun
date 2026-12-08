import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import type { AppMeta } from '../../layers/core/app/stores/desktop'
import { IntentSourceClosed, useIntentStore } from '../../layers/core/app/stores/intent'
import type { Intent, IntentRule } from '../../layers/core/app/utils/intent'
import {
  defaultIntentKey, intentKeys, preferredIntentCandidate, resolveIntentCandidates
} from '../../layers/core/app/utils/intent'
import { createLocalHtmlPreview } from '../../layers/browser/app/utils/local-html'

const rule = (options: Partial<IntentRule> = {}): IntentRule => ({
  actions: ['open'], kind: 'file', window: 'new', ...options
})
const app = (id: string, options?: Partial<IntentRule>): AppMeta => ({
  id, name: id, nameKey: id, icon: '', component: '', defaultWidth: 500, defaultHeight: 400, intents: [rule(options)]
})
const file = (path: string, mime?: string) => ({
  kind: 'file' as const, ref: { mountId: 'drive', path }, mime
})

describe('Intent resolution', () => {
  it('ranks optional conditions by specificity before priority, and normalizes all formats', () => {
    const keys = intentKeys('open', file('/has.dot/ReSuMe.MD', ' Text/Markdown; charset=utf-8 '))
    const apps = [
      app('all', { priority: 1000 }),
      app('wildcard', { mimeTypes: ['TEXT/*'], priority: 1000 }),
      app('mime', { mimeTypes: ['text/markdown'], priority: 1000 }),
      app('extension', { extensions: ['.Md'], priority: 10 }),
      app('filename', { filenames: ['RESUME.MD'], extensions: ['txt'] })
    ]
    const candidates = resolveIntentCandidates(apps, keys)
    expect(candidates.map(candidate => candidate.app.id)).toEqual(['filename', 'extension', 'mime', 'wildcard', 'all'])
    expect(preferredIntentCandidate(candidates, keys, [])?.app.id).toBe('filename')
    expect(defaultIntentKey(keys, candidates, [])?.format).toBe('filename')
  })

  it('prompts for ties independent of app order and ignores absent or incapable defaults', () => {
    const keys = intentKeys('open', file('/a.txt'))
    const apps = [app('b', { extensions: ['txt'] }), app('a', { extensions: ['txt'] }), app('edit', { actions: ['edit'] })]
    for (const registered of [apps, apps.toReversed()]) {
      const candidates = resolveIntentCandidates(registered, keys)
      expect(candidates.map(candidate => candidate.app.id)).toEqual(['a', 'b'])
      expect(preferredIntentCandidate(candidates, keys, keys.map(key => ({ key, appId: 'edit' })))).toBeUndefined()
      expect(preferredIntentCandidate(candidates, keys, keys.map(key => ({ key, appId: 'missing' })))).toBeUndefined()
    }
    const prioritized = [...apps, app('c', { extensions: ['txt'], priority: 2 })]
    expect(preferredIntentCandidate(resolveIntentCandidates(prioritized, keys), keys, [])?.app.id).toBe('c')
  })

  it('lists unmatched receivers and honors an explicit default for an unknown format', () => {
    const keys = intentKeys('open', file('/folder.dot/.ENV'))
    const candidates = resolveIntentCandidates([app('viewer', { extensions: ['png'] })], keys)
    const key = defaultIntentKey(keys, candidates, [])
    expect(key).toMatchObject({ format: 'filename', value: '.env' })
    expect(keys.map(key => key.format)).toEqual(['filename', 'kind'])
    expect(candidates[0]?.specificity).toBe(0)
    expect(preferredIntentCandidate(candidates, keys, [])).toBeUndefined()
    expect(preferredIntentCandidate(candidates, keys, key ? [{ key, appId: 'viewer' }] : [])?.app.id).toBe('viewer')
    expect(defaultIntentKey(intentKeys('open', file('/unknown.FOO')), candidates, [])?.value).toBe('foo')
  })

  it('accepts custom Actions and handles the universal MIME wildcard', () => {
    const keys = intentKeys('export', file('/unknown', 'application/octet-stream'))
    const candidates = resolveIntentCandidates([app('exporter', { actions: ['export'], mimeTypes: ['*/*'] })], keys)
    expect(candidates[0]?.specificity).toBe(2)
  })
})

describe('Intent delivery queues', () => {
  let pinia: ReturnType<typeof createPinia>
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
  })
  afterEach(() => disposePinia(pinia))

  const intent: Intent = { action: 'open', items: [file('/one.txt')] }
  const second: Intent = { action: 'view', items: [file('/two.txt')] }

  it('waits for its own receiver and delivers consecutive requests once, in FIFO order', async () => {
    const desktop = useDesktopStore()
    const broker = useIntentStore()
    const one = desktop.openWindow(app('one'))
    const two = desktop.openWindow(app('two'))
    const unrelated = vi.fn()
    let finish!: () => void
    const pause = new Promise<void>((resolve) => {
      finish = resolve
    })
    const receiver = vi.fn().mockReturnValueOnce(pause)
    const firstDelivery = broker.deliver(one, intent)
    const secondDelivery = broker.deliver(one, second)
    broker.attach(two, unrelated)
    expect(unrelated).not.toHaveBeenCalled()
    broker.attach(one, receiver)
    await expect(firstDelivery).resolves.toBe(one)
    expect(receiver).toHaveBeenCalledTimes(1)
    finish()
    await expect(secondDelivery).resolves.toBe(one)
    expect(receiver.mock.calls.map(call => call[0])).toEqual([intent, second])
  })

  it('settles pending deliveries and choices when their windows close', async () => {
    const desktop = useDesktopStore()
    const broker = useIntentStore()
    const one = desktop.openWindow(app('one'))
    const two = desktop.openWindow(app('two'))
    const firstChoice = broker.choose({ sourceWindowId: one, label: 'one', candidates: [] })
    const nextChoice = broker.choose({ sourceWindowId: two, label: 'two', candidates: [] })
    const pending = expect(broker.deliver(one, intent)).rejects.toThrow('closed')
    const sourceDelivery = expect(broker.deliver(two, second, one)).rejects.toBeInstanceOf(IntentSourceClosed)
    const staleId = broker.activeChoice?.id
    desktop.closeWindow(one)
    await pending
    await sourceDelivery
    await expect(firstChoice).resolves.toBeUndefined()
    expect(broker.activeChoice?.label).toBe('two')
    if (staleId !== undefined) broker.finishChoice(staleId)
    expect(broker.activeChoice?.label).toBe('two')
    desktop.closeWindow(two)
    await expect(nextChoice).resolves.toBeUndefined()
  })
})

it('puts a restrictive policy before the HTML in both preview documents', () => {
  const preview = createLocalHtmlPreview('<script>document.title="test"</script>')
  expect(preview.match(/frame-src 'none'/g)).toHaveLength(2)
  expect(preview).toContain('sandbox="allow-scripts"')
  expect(preview).toContain('&lt;script&gt;document.title=&quot;test&quot;&lt;/script&gt;')
  expect(preview).not.toContain('<script>')
  expect(preview).not.toContain('allow-same-origin')
})
