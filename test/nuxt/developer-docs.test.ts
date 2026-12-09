import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useIntent, useNuxtApp } from '#imports'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import type { AppMeta } from '#layers/txunos-core/app/stores/desktop'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import type { IntentPreferences } from '#layers/txunos-core/app/stores/intent'
import DeveloperDocsApp from '#layers/txunos-developer-docs/app/components/apps/DeveloperDocsApp.vue'
import SettingsDefaultApps from '#layers/txunos-settings/app/components/settings/SettingsDefaultApps.vue'
import TerminalApp from '#layers/txunos-terminal/app/components/apps/TerminalApp.vue'
import { DocsOfflineSyncManager } from '../../layers/developer-docs/app/generated/engine/offline-sync'
import type { CommittedDocsRecord, DocsMetaStore, RuntimeOfflineVerification } from '../../layers/developer-docs/app/generated/engine/offline-sync'

const storage = vi.hoisted(() => ({ preferences: undefined as IntentPreferences | undefined }))
vi.mock('#layers/txunos-core/app/utils/filesystem-storage', async importOriginal => ({
  ...await importOriginal<typeof import('#layers/txunos-core/app/utils/filesystem-storage')>(),
  loadFilesystemState: async () => structuredClone(storage.preferences),
  updateFilesystemState: async (_: string, update: (previous: IntentPreferences | undefined) => IntentPreferences) => {
    storage.preferences = structuredClone(update(structuredClone(storage.preferences)))
    return structuredClone(storage.preferences)
  }
}))

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DOCS_PUBLIC_DIR = path.join(REPO_ROOT, 'layers/developer-docs/public/developer-docs')

async function switchTestLocale(desktop: ReturnType<typeof useDesktopStore>, next: 'ja' | 'en'): Promise<void> {
  desktop.setLocale(next)
  const i18n = useNuxtApp().$i18n as { setLocale?: (loc: 'ja' | 'en') => Promise<void> } | undefined
  if (i18n?.setLocale) {
    await i18n.setLocale(next)
  }
}

function createMockCacheStorage() {
  const store = new Map<string, Map<string, Response>>()
  const cachesApi = {
    open: async (name: string) => {
      let entries = store.get(name)
      if (!entries) {
        entries = new Map()
        store.set(name, entries)
      }
      return {
        match: async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url
          return entries!.get(key)?.clone()
        },
        put: async (req: RequestInfo | URL, res: Response) => {
          const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url
          entries!.set(key, res.clone())
        },
        keys: async () => Array.from(entries!.keys(), url => new Request(url))
      } as unknown as Cache
    },
    has: async (name: string) => store.has(name),
    keys: async () => Array.from(store.keys()),
    delete: async (name: string) => store.delete(name),
    match: async () => undefined
  } as unknown as CacheStorage
  return { cachesApi, store }
}

function createDiskFetch(shouldFail?: () => boolean): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    if (shouldFail?.()) throw new Error('simulated network failure')
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const idx = url.indexOf('/developer-docs/')
    if (idx === -1) return new Response('not found', { status: 404 })
    const rel = url.slice(idx + '/developer-docs/'.length)
    const diskPath = path.join(DOCS_PUBLIC_DIR, rel)
    if (!fs.existsSync(diskPath)) return new Response('not found', { status: 404 })
    const body = fs.readFileSync(diskPath, 'utf8')
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } })
  }) as unknown as typeof fetch
}

function createMetaStore(): DocsMetaStore {
  const map = new Map<string, CommittedDocsRecord>()
  return {
    get: async scope => map.get(scope) ?? null,
    set: async (record) => { map.set(record.scope, structuredClone(record)) },
    delete: async (scope) => { map.delete(scope) }
  }
}

function createSyncManager(options: {
  runtime?: RuntimeOfflineVerification
  shouldFail?: () => boolean
} = {}) {
  const { cachesApi } = createMockCacheStorage()
  return new DocsOfflineSyncManager({
    baseURL: '/',
    origin: 'http://localhost:3000',
    fetch: createDiskFetch(options.shouldFail),
    caches: cachesApi,
    metaStore: createMetaStore(),
    verifyRuntimeOffline: async () => options.runtime ?? {
      swActive: true,
      shellCached: true,
      verifiedAssets: ['http://localhost:3000/_nuxt/entry.js'],
      missingAssets: []
    }
  })
}

describe('Developer Docs Nuxt integration', () => {
  let desktop: ReturnType<typeof useDesktopStore>
  let broker: ReturnType<typeof useIntentStore>
  let registered: AppMeta[]

  beforeEach(async () => {
    desktop = useDesktopStore()
    broker = useIntentStore()
    registered = desktop.apps.slice()
    await broker.resetDefaults()
    await broker.setScope('current')
    await switchTestLocale(desktop, 'ja')
  })

  afterEach(async () => {
    for (const win of desktop.windows.slice()) desktop.closeWindow(win.id)
    desktop.apps = registered
    await switchTestLocale(desktop, 'ja')
    vi.restoreAllMocks()
  })

  it('registers Developer Docs with txun://docs URL intent rule and renders generated content + API reference', async () => {
    const appMeta = desktop.apps.find(a => a.id === 'developer-docs')
    expect(appMeta).toBeDefined()
    expect(appMeta?.intents?.[0]).toMatchObject({
      actions: ['open', 'view'],
      kind: 'url',
      urlPatterns: [{ scheme: 'txun', host: 'docs' }],
      window: 'reuse'
    })

    const windowId = desktop.openWindow(appMeta!)
    const manager = createSyncManager()
    const wrapper = await mountSuspended(DeveloperDocsApp, {
      props: { windowId, syncManager: manager }
    })

    try {
      await vi.waitFor(() => expect(wrapper.text()).toContain('はじめに'))
      expect(wrapper.text()).toContain('オフライン対応')

      // API リファレンスページへ移動し、自動生成シンボルが表示されることを確認
      const intentNav = wrapper.findAll('nav a').find(a => a.text().includes('Intent システム'))
      expect(intentNav).toBeDefined()
      await intentNav!.trigger('click')
      await vi.waitFor(() => expect(wrapper.text()).toContain('useIntent'))
      expect(wrapper.text()).toContain('IntentUrlPattern')

      // システム言語を英語へ切替えると同一ページ ID の英語原本に切り替わる
      await switchTestLocale(desktop, 'en')
      await vi.waitFor(() => expect(wrapper.text()).toContain('Intent System'))
      expect(wrapper.text()).toContain('Public API Symbols')
    } finally {
      wrapper.unmount()
    }
  })

  it('operates in honest online mode without claiming offline-ready when no Service Worker exists', async () => {
    const appMeta = desktop.apps.find(a => a.id === 'developer-docs')!
    const windowId = desktop.openWindow(appMeta)
    const manager = createSyncManager({
      runtime: {
        swActive: false,
        shellCached: false,
        verifiedAssets: [],
        missingAssets: [],
        reason: 'no-service-worker'
      }
    })
    const wrapper = await mountSuspended(DeveloperDocsApp, {
      props: { windowId, syncManager: manager }
    })

    try {
      await vi.waitFor(() => expect(wrapper.text()).toContain('はじめに'))
      expect(wrapper.text()).toContain('オンライン閲覧')
      expect(wrapper.text()).not.toContain('オフライン対応')
    } finally {
      wrapper.unmount()
    }
  })

  it('shows retry UI on initial download failure and recovers on retry', async () => {
    const appMeta = desktop.apps.find(a => a.id === 'developer-docs')!
    const windowId = desktop.openWindow(appMeta)
    let fail = true
    const manager = createSyncManager({ shouldFail: () => fail })
    const wrapper = await mountSuspended(DeveloperDocsApp, {
      props: { windowId, syncManager: manager }
    })

    try {
      await vi.waitFor(() => expect(wrapper.text()).toContain('ドキュメントの取得に失敗しました'))
      fail = false
      const retryBtn = wrapper.findAll('button').find(b => b.text().includes('再試行'))
      expect(retryBtn).toBeDefined()
      await retryBtn!.trigger('click')
      await vi.waitFor(() => expect(wrapper.text()).toContain('はじめに'))
    } finally {
      wrapper.unmount()
    }
  })

  it('delivers txun://docs Intent URLs, handles missing page/anchor safely, and rejects uninstalled layer without launching Browser', async () => {
    const appMeta = desktop.apps.find(a => a.id === 'developer-docs')!
    const windowId = desktop.openWindow(appMeta)
    const manager = createSyncManager()
    const wrapper = await mountSuspended(DeveloperDocsApp, {
      props: { windowId, syncManager: manager }
    })

    try {
      await vi.waitFor(() => expect(wrapper.text()).toContain('はじめに'))

      // 有効な txun://docs URL で既存ウィンドウを再利用してページ移動
      const okRes = await useIntent().dispatchIntent({
        action: 'open',
        items: [{ kind: 'url', url: 'txun://docs/api/filesystem#fileref-model' }]
      })
      expect(okRes.status).toBe('delivered')
      expect(okRes.items[0]).toMatchObject({ status: 'delivered', appId: 'developer-docs', windowId })
      await vi.waitFor(() => expect(wrapper.text()).toContain('useFileSystem'))

      // 存在しないアンカーはページ先頭 + 警告通知を表示して安全に扱う
      await useIntent().dispatchIntent({
        action: 'open',
        items: [{ kind: 'url', url: 'txun://docs/guide/setup#non-existent-anchor' }]
      })
      await vi.waitFor(() => expect(wrapper.text()).toContain('指定された見出しが見つかりませんでした'))

      // 存在しないページ ID は安全な Not Found 画面を表示
      await useIntent().dispatchIntent({
        action: 'open',
        items: [{ kind: 'url', url: 'txun://docs/does-not-exist' }]
      })
      await vi.waitFor(() => expect(wrapper.text()).toContain('ページが見つかりませんでした'))

      // 不正 URL は安全に no-candidate となり Browser を開かない
      const badRes = await useIntent().dispatchIntent({
        action: 'open',
        items: [{ kind: 'url', url: 'txun://' }]
      })
      expect(badRes.status).toBe('no-candidate')

      // Developer Docs 未導入時も txun://docs/... は Browser へ誤配送されない
      desktop.apps = registered.filter(a => a.id !== 'developer-docs')
      const uninstalledRes = await useIntent().dispatchIntent({
        action: 'open',
        items: [{ kind: 'url', url: 'txun://docs/guide/getting-started' }]
      })
      expect(uninstalledRes.status).toBe('no-candidate')
      expect(desktop.windows.some(w => w.appId === 'browser')).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('dispatches txun://docs/... URLs from Terminal intent command and exposes URL patterns in SettingsDefaultApps', async () => {
    const docsMeta = desktop.apps.find(a => a.id === 'developer-docs')!
    const docsWinId = desktop.openWindow(docsMeta)
    const docsWrapper = await mountSuspended(DeveloperDocsApp, {
      props: { windowId: docsWinId, syncManager: createSyncManager() }
    })

    const terminalMeta = desktop.apps.find(a => a.id === 'terminal')!
    const terminalWinId = desktop.openWindow(terminalMeta)
    const terminalWrapper = await mountSuspended(TerminalApp, {
      props: { windowId: terminalWinId }
    })

    const settingsMeta = desktop.apps.find(a => a.id === 'settings')!
    const settingsWinId = desktop.openWindow(settingsMeta)
    const settingsWrapper = await mountSuspended(SettingsDefaultApps, {
      props: { windowId: settingsWinId }
    })

    try {
      await vi.waitFor(() => expect(docsWrapper.text()).toContain('はじめに'))
      await flushPromises()

      // SettingsDefaultApps に http:, https:, txun://docs が表示される
      expect(settingsWrapper.text()).toContain('txun://docs')
      expect(settingsWrapper.text()).toContain('https:')

      // Terminal の intent コマンドから txun://docs/cookbook/minimal-app を開く
      const input = terminalWrapper.find('input')
      expect(input.exists()).toBe(true)
      await input.setValue('intent open txun://docs/cookbook/minimal-app#registration')
      await input.trigger('keydown', { key: 'Enter' })

      await vi.waitFor(() => expect(docsWrapper.text()).toContain('最小アプリの作成'))
    } finally {
      docsWrapper.unmount()
      terminalWrapper.unmount()
      settingsWrapper.unmount()
    }
  })
})
