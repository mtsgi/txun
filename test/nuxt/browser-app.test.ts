import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStorage, useDesktopStore, useFileSystemStore, useIntent } from '#imports'
import BrowserApp from '#layers/txunos-browser/app/components/apps/BrowserApp.vue'
import { createLocalTab, createWebTab, useBrowserStore } from '#layers/txunos-browser/app/stores/browser'

describe('BrowserApp integrated workflows', () => {
  let desktop: ReturnType<typeof useDesktopStore>
  let browser: ReturnType<typeof useBrowserStore>
  let fs: ReturnType<typeof useFileSystemStore>

  beforeEach(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    vi.stubGlobal('IDBKeyRange', IDBKeyRange)
    desktop = useDesktopStore()
    browser = useBrowserStore()
    fs = useFileSystemStore()
    browser.isInitialized = false
    browser.bookmarks = []
    browser.history = []
    browser.projects = []
    browser.webApps = []
    browser.sitePermissions = {}
    browser.knownStorageSites = {}
    browser.savedSession = null
    browser.closedTabs = []
    browser.downloads = []
    browser.windowBuckets = {}
    browser.devToolsConsole = {}
    browser.devToolsNetwork = {}

    vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
    fs.mounts = [{
      id: 'txunos-default',
      name: 'Built-in Drive',
      kind: 'internal',
      permission: 'granted',
      available: true,
      createdAt: 0,
      updatedAt: 0
    }]
    fs.isRestored = true
  })

  afterEach(() => {
    for (const win of desktop.windows.slice()) desktop.closeWindow(win.id)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('preserves existing bookmarks and settings keys on initialize and renders integrated home', async () => {
    const legacyArea = useAppStorage('browser', 'data')
    await legacyArea.saveState('bookmarks', [{ url: 'https://nuxt.com', title: 'Nuxt' }])
    await legacyArea.saveState('settings', { homeUrl: 'https://example.org' })

    const appMeta = desktop.apps.find(a => a.id === 'browser')!
    const winId = desktop.openWindow(appMeta)
    const wrapper = await mountSuspended(BrowserApp, {
      props: { windowId: winId },
      global: { stubs: { UTooltip: { template: '<slot />' } } }
    })
    try {
      await flushPromises()
      await vi.waitFor(() => expect(browser.isInitialized).toBe(true))
      expect(browser.bookmarks).toEqual([{ url: 'https://nuxt.com', title: 'Nuxt' }])
      expect(browser.settings.homeUrl).toBe('https://example.org')
      expect(browser.settings.homeMode).toBe('integrated')
      expect(wrapper.text()).toContain('Nuxt')
    } finally {
      wrapper.unmount()
    }
  })

  it('supports tab pin, reorder, duplicate, reopen closed, multi-window move, and lazy session restore', async () => {
    await browser.initialize()
    const appMeta = desktop.apps.find(a => a.id === 'browser')!
    const winA = desktop.openWindow(appMeta, {}, true)
    const winB = desktop.openWindow(appMeta, {}, true)

    const t1 = createWebTab('https://one.example', 'One')
    const t2 = createWebTab('https://two.example', 'Two')
    const t3 = createLocalTab({ rootRef: { mountId: 'txunos-default', path: '/demo' }, pagePath: '/index.html', title: 'Demo' })
    browser.registerWindowBucket(winA, [t1, t2, t3], t1.id)
    browser.registerWindowBucket(winB)

    // Pin t3 -> moves to front
    browser.togglePinTab(winA, t3.id)
    expect(browser.getWindowBucket(winA).tabs[0]?.id).toBe(t3.id)

    // Duplicate t1
    const dup = browser.duplicateTab(winA, t1.id)
    expect(dup).not.toBeNull()
    expect(browser.getWindowBucket(winA).tabs).toHaveLength(4)

    // Reorder non-pinned tabs
    browser.reorderTabs(winA, 1, 2)
    expect(browser.getWindowBucket(winA).tabs[0]?.pinned).toBe(true)

    // Move tab to another window
    expect(browser.moveTabToWindow(winA, t2.id, winB)).toBe(true)
    expect(browser.getWindowBucket(winB).tabs.some(t => t.id === t2.id)).toBe(true)

    // Push & pop closed tab
    browser.pushClosedTab(t1)
    const reopened = browser.popClosedTab()
    expect(reopened?.url).toBe('https://one.example')

    // Persist session and restore lazily in a new window
    await browser.persistSessionNow()
    const winC = desktop.openWindow(appMeta, {}, true)
    const restored = browser.restorePreviousSessionForWindow(winC)
    expect(restored).not.toBeNull()
    const activeCount = restored!.filter(t => !t.lazy).length
    const lazyCount = restored!.filter(t => t.lazy).length
    expect(activeCount).toBeGreaterThanOrEqual(1)
    expect(lazyCount).toBeGreaterThanOrEqual(1)
  })

  it('tracks browsing history search/delete/clear, caps DevTools ring buffers at 500, and handles local downloads + Q21 fallback', async () => {
    await browser.initialize()

    // History management
    await browser.recordHistory({ url: 'https://alpha.test', title: 'Alpha', kind: 'web' })
    await browser.recordHistory({ url: 'https://beta.test', title: 'Beta', kind: 'web' })
    expect(browser.history).toHaveLength(2)
    await browser.deleteHistoryEntry(browser.history[0]!.id)
    expect(browser.history).toHaveLength(1)
    await browser.clearHistory()
    expect(browser.history).toHaveLength(0)

    // DevTools 500-entry ring buffer cap
    for (let i = 0; i < 550; i++) {
      browser.appendConsoleLog('tab-x', { id: `c-${i}`, level: 'log', text: `msg ${i}`, timestamp: i })
      browser.appendNetworkLog('tab-x', { id: `n-${i}`, url: `/f${i}`, method: 'GET', status: 200, durationMs: 1, resourceType: 'fetch', timestamp: i })
    }
    expect(browser.devToolsConsole['tab-x']).toHaveLength(500)
    expect(browser.devToolsNetwork['tab-x']).toHaveLength(500)

    // Local resource download to Core FS
    vi.spyOn(fs, 'mkdir').mockResolvedValue()
    vi.spyOn(fs, 'readFileBlob').mockResolvedValue(new File(['hello world'], 'hello.txt', { type: 'text/plain' }))
    const writeSpy = vi.spyOn(fs, 'writeFile').mockResolvedValue()
    const dl = await browser.startDownload({
      url: 'txun://local/txunos-default/site/~/hello.txt'
    })
    expect(dl.status).toBe('completed')
    expect(dl.targetRef).toEqual({ mountId: 'txunos-default', path: '/Downloads/hello.txt' })
    expect(writeSpy).toHaveBeenCalledOnce()

    // Q21 single-HTML fallback renders IsolatedHtmlPreview with fallback banner
    await browser.updateSettings({ preferSingleHtmlFallback: true })
    vi.spyOn(fs, 'stat').mockResolvedValue({ mountId: 'txunos-default', path: '/site/index.html', name: 'index.html', kind: 'file', mime: 'text/html' })
    vi.spyOn(fs, 'readTextFile').mockResolvedValue('<!doctype html><html><body><h1>Fallback</h1></body></html>')
    const appMeta = desktop.apps.find(a => a.id === 'browser')!
    const winId = desktop.openWindow(appMeta)
    const wrapper = await mountSuspended(BrowserApp, {
      props: { windowId: winId },
      global: { stubs: { UTooltip: { template: '<slot />' } } }
    })
    try {
      await useIntent().dispatchIntent({
        action: 'view',
        items: [{ kind: 'file', ref: { mountId: 'txunos-default', path: '/site/index.html' } }]
      })
      await flushPromises()
      await vi.waitFor(() => expect(wrapper.text()).toContain('single-HTML'))
      expect(wrapper.get('iframe[srcdoc]').attributes('sandbox')).toBe('allow-scripts')
    } finally {
      wrapper.unmount()
    }
  })
})
