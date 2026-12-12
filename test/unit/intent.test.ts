import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import type { AppMeta } from '../../layers/core/app/stores/desktop'
import { IntentSourceClosed, useIntentStore } from '../../layers/core/app/stores/intent'
import type { Intent, IntentRule } from '../../layers/core/app/utils/intent'
import {
  defaultIntentKey, intentKeys, intentMimeCategory, preferredIntentCandidate, resolveIntentCandidates
} from '../../layers/core/app/utils/intent'
import { createLocalHtmlPreview } from '../../layers/core/app/utils/local-html'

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

  it('derives a category without declaring category support, and prioritizes more specific stored defaults', () => {
    const keys = intentKeys('view', file('/photo.png', 'IMAGE/PNG'))
    const byExtension = keys.find(key => key.format === 'extension')!
    const exact = keys.find(key => key.value === 'image/png')!
    const category = keys.find(key => key.value === 'image/*')!
    expect(intentMimeCategory(exact)).toEqual(category)
    expect(intentMimeCategory(category)).toBeUndefined()
    const receivers = [
      app('extension', { actions: ['view'], extensions: ['png'] }),
      app('mime', { actions: ['view'], mimeTypes: ['image/png'] }),
      app('category', { actions: ['view'], mimeTypes: ['image/webp'] })
    ]
    expect(resolveIntentCandidates(receivers, [category]).every(candidate => candidate.specificity === 0)).toBe(true)
    const candidates = resolveIntentCandidates(receivers, keys)
    const defaults = [{ key: category, appId: 'category' }, { key: exact, appId: 'mime' }, { key: byExtension, appId: 'extension' }]
    expect(preferredIntentCandidate(candidates, keys, defaults)?.app.id).toBe('extension')
    expect(preferredIntentCandidate(candidates, keys, defaults.slice(0, 2))?.app.id).toBe('mime')
    expect(preferredIntentCandidate(candidates, keys, defaults.slice(0, 1))?.app.id).toBe('category')
    expect(preferredIntentCandidate(candidates, keys, [{ key: { ...category, action: 'open' }, appId: 'category' }])?.app.id).toBe('extension')
  })

  it('uses MIME for an ambiguous extension only on opted-in rules', () => {
    const extension = ['ogg']
    const receivers = [
      app('audio', { actions: ['play'], extensions: extension, extensionMimeTypes: ['audio/*'] }),
      app('video', { actions: ['play'], extensions: extension, extensionMimeTypes: ['video/*'], priority: 10 }),
      app('generic', { actions: ['play'], priority: 100 })
    ]
    for (const [mime, expected] of [
      [' AUDIO/X-OGG; charset=UTF-8 ', 'audio'],
      ['video/ogg', 'video'],
      ['application/ogg', 'video'],
      ['', 'video']
    ] as const) {
      const keys = intentKeys('play', file('/fixture.OGG', mime))
      const candidates = resolveIntentCandidates(receivers, keys)
      expect(preferredIntentCandidate(candidates, keys, [])?.app.id).toBe(expected)
      expect(candidates.at(-1)?.app.id).toBe('generic')
    }
  })

  it('matches URL requirements by scheme, host and path while preserving web defaults', () => {
    const browser = app('browser', { kind: 'url' })
    const docs = app('docs', { kind: 'url', urls: [{ scheme: 'TXUN:', host: 'Docs' }] })
    const namespaced = app('api', { kind: 'url', urls: [{ scheme: 'txun', host: 'docs', pathPrefix: '/api' }] })
    const receivers = [browser, docs, namespaced]
    const url = (value: string) => intentKeys('open', { kind: 'url', url: value })
    const saved = [{ key: { action: 'open', kind: 'url', format: 'kind', value: '' } as const, appId: 'browser' }]
    const api = url('txun://DOCS/api/filesystem#operations')
    const candidates = resolveIntentCandidates(receivers, api)
    expect(candidates.map(item => item.app.id)).toEqual(['api', 'docs'])
    expect(preferredIntentCandidate(candidates, api, saved)?.app.id).toBe('api')
    expect(defaultIntentKey(api, candidates, [])?.value).toBe('txun://docs/api')
    expect(resolveIntentCandidates(receivers, url('txun://docs/apix'))).toMatchObject([{ app: { id: 'docs' } }])
    expect(resolveIntentCandidates(receivers, url('txun://other/api'))).toEqual([])
    expect(resolveIntentCandidates(receivers, url('broken URL'))).toEqual([])
    const web = url('https://example.test/api')
    expect(preferredIntentCandidate(resolveIntentCandidates(receivers, web), web, saved)?.app.id).toBe('browser')
    expect(resolveIntentCandidates([browser], api)).toEqual([])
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
  const preview = createLocalHtmlPreview('<script>document.title="test"</script>', true)
  expect(preview.match(/frame-src 'none'/g)).toHaveLength(2)
  expect(preview).toContain('sandbox="allow-scripts"')
  expect(preview).toContain('&lt;script&gt;document.title=&quot;test&quot;&lt;/script&gt;')
  expect(preview).not.toContain('<script>')
  expect(preview).not.toContain('allow-same-origin')
})

it('locks the WebRTC entry points before running local file scripts', () => {
  const preview = createLocalHtmlPreview('<script>sample()</script>', true)
  const [, source] = /srcdoc="([^"]+)"/.exec(preview) ?? []
  const document = source?.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
  const scripts = [...(document ?? '').matchAll(/<script>([\s\S]*?)<\/script>/g)]
  expect(scripts).toHaveLength(2)
  expect(scripts[1]?.[1]).toBe('sample()')
  const previewWindow = {
    RTCPeerConnection: vi.fn(),
    webkitRTCPeerConnection: vi.fn(),
    mozRTCPeerConnection: vi.fn()
  }
  const bootstrap = new Function('window', scripts[0]?.[1] ?? '')
  bootstrap(previewWindow)
  for (const name of Object.keys(previewWindow)) {
    expect(Object.getOwnPropertyDescriptor(previewWindow, name))
      .toMatchObject({ configurable: false, writable: false, value: undefined })
  }
})

it('disables scripts by default in the shared preview', () => {
  const preview = createLocalHtmlPreview('<h1>Preview</h1>')
  expect(preview.match(/script-src 'none'/g)).toHaveLength(2)
  expect(preview).toContain('sandbox=""')
})
