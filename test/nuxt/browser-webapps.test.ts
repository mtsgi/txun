import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStorage, useDesktopStore, useFileSystemStore } from '#imports'
import { registerDesktop } from '#layers/txunos-core/app/utils/app-reset'
import SettingsApps from '#layers/txunos-settings/app/components/settings/SettingsApps.vue'
import BrowserWebApp from '#layers/txunos-browser/app/components/apps/BrowserWebApp.vue'
import { useBrowserStore } from '#layers/txunos-browser/app/stores/browser'
import { makeLocalSiteId, siteStorageKey } from '#layers/txunos-browser/app/utils/address'

describe('Standalone Web Apps, shared storage deduplication, and cross-tab reset safety', () => {
  let desktop: ReturnType<typeof useDesktopStore>
  let browser: ReturnType<typeof useBrowserStore>
  let fs: ReturnType<typeof useFileSystemStore>
  let originalLocks: PropertyDescriptor | undefined

  beforeEach(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    vi.stubGlobal('IDBKeyRange', IDBKeyRange)
    vi.stubGlobal('BroadcastChannel', class extends EventTarget {
      postMessage() {}
      close() {}
    })
    let heldLease = ''
    const locks = {
      request(name: string, run: () => Promise<unknown>) {
        if (name.startsWith('txun:desktop:')) heldLease = name
        return run()
      },
      query: async () => ({ held: heldLease ? [{ name: heldLease }] : [] })
    }
    originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks')
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })

    desktop = useDesktopStore()
    browser = useBrowserStore()
    fs = useFileSystemStore()
    await registerDesktop(desktop)

    browser.isInitialized = false
    browser.webApps = []
    browser.projects = []
    browser.sitePermissions = {}
    browser.knownStorageSites = {}
    browser.windowBuckets = {}
    desktop.setPinnedAppIds([])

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
    await browser.initialize(true)
  })

  afterEach(() => {
    for (const win of desktop.windows.slice()) desktop.closeWindow(win.id)
    for (const app of desktop.apps.slice()) {
      if (app.origin === 'dynamic') desktop.unregisterApp(app.id)
    }
    desktop.setPinnedAppIds([])
    if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks)
    else Reflect.deleteProperty(navigator, 'locks')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('registers, deduplicates, pins via single-source pinnedAppIds, and shows Web Apps in Settings without double-counting shared storage', async () => {
    const siteId = makeLocalSiteId('txunos-default', '/sites/memo')
    const scopeKey = siteStorageKey(siteId)
    await useAppStorage(scopeKey, 'data').saveState('kv:note', 'hello shared data')
    await browser.noteSiteStorageUsed(siteId)

    // Register local Web App
    const first = await browser.registerWebApp({
      kind: 'local',
      siteId,
      name: 'Quick Memo',
      description: 'Offline notes',
      startUrl: '/index.html',
      scope: '/',
      rootRef: { mountId: 'txunos-default', path: '/sites/memo' },
      mode: 'static',
      pinToTaskbar: true
    })
    expect(first.updated).toBe(false)
    const dynAppId = `webapp:${first.record.id}`
    expect(desktop.apps.some(a => a.id === dynAppId && a.origin === 'dynamic' && a.appType === 'web-app')).toBe(true)
    expect(desktop.pinnedAppIds).toContain(dynAppId)

    // Registering same siteId deduplicates and updates rather than duplicating
    const second = await browser.registerWebApp({
      kind: 'local',
      siteId,
      name: 'Quick Memo v2',
      startUrl: '/index.html',
      scope: '/',
      rootRef: { mountId: 'txunos-default', path: '/sites/memo' },
      pinToTaskbar: false
    })
    expect(second.updated).toBe(true)
    expect(second.record.id).toBe(first.record.id)
    expect(browser.webApps).toHaveLength(1)
    expect(desktop.pinnedAppIds).not.toContain(dynAppId)

    // Unregistered site with data also appears in extraScopes
    const unregSite = makeLocalSiteId('txunos-default', '/sites/scratch')
    await useAppStorage(siteStorageKey(unregSite), 'data').saveState('kv:k', 'unregistered payload')
    await browser.noteSiteStorageUsed(unregSite)

    // Verify SettingsApps renders Web App badge and deduplicated storage scopes
    const settingsMeta = desktop.apps.find(a => a.id === 'settings')!
    const settingsWin = desktop.openWindow(settingsMeta)
    const wrapper = await mountSuspended(SettingsApps, {
      props: { windowId: settingsWin },
      global: { stubs: { UTooltip: { template: '<slot />' } } }
    })
    try {
      await flushPromises()
      expect(wrapper.text()).toContain('Quick Memo v2')
      // Click Storage tab and verify no duplicate key counting
      const storageTab = wrapper.findAll('button').find(b => b.text().includes('Storage') || b.text().includes('ストレージ'))
      expect(storageTab).toBeDefined()
      await storageTab!.trigger('click')
      await flushPromises()
      const measureBtn = wrapper.findAll('button').find(b => b.text().includes('Measure usage') || b.text().includes('使用量を計測'))
      expect(measureBtn).toBeDefined()
      await measureBtn!.trigger('click')
      await flushPromises()
      await vi.waitFor(() => expect(wrapper.text()).toContain('/sites/scratch'))
      expect(wrapper.text()).toContain('Quick Memo v2')
      // Shared site storageKey is counted under Quick Memo v2 and NOT duplicated under extraScopes
      expect(wrapper.text()).not.toContain('Built-in Drive:/sites/memo')
    } finally {
      wrapper.unmount()
    }
  })

  it('enforces close guard veto on shared site clear, invalidates stale handles, preserves original drive files, and retains data on keep-unregister', async () => {
    const siteId = makeLocalSiteId('txunos-default', '/sites/todo')
    const scopeKey = siteStorageKey(siteId)
    const staleHandle = useAppStorage(scopeKey, 'data')
    await staleHandle.saveState('kv:items', '["milk"]')
    await browser.noteSiteStorageUsed(siteId)

    const deleteFileSpy = vi.spyOn(fs, 'deleteEntry').mockResolvedValue()
    vi.spyOn(fs, 'stat').mockResolvedValue({ mountId: 'txunos-default', path: '/sites/todo/index.html', name: 'index.html', kind: 'file' })
    vi.spyOn(fs, 'readFileBlob').mockResolvedValue(new File(['<!doctype html><html><body>Todo</body></html>'], 'index.html', { type: 'text/html' }))

    const { record } = await browser.registerWebApp({
      kind: 'local',
      siteId,
      name: 'Todo App',
      startUrl: '/index.html',
      scope: '/app/',
      rootRef: { mountId: 'txunos-default', path: '/sites/todo' },
      mode: 'static',
      pinToTaskbar: true
    })
    const dynApp = desktop.apps.find(a => a.id === `webapp:${record.id}`)!
    const webWinId = desktop.openWindow(dynApp)

    const wrapper = await mountSuspended(BrowserWebApp, {
      props: { windowId: webWinId },
      global: { stubs: { UTooltip: { template: '<slot />' } } }
    })
    // Register close guard after mount to deterministically test veto -> approve path
    let allowClose = false
    const unregisterGuard = desktop.registerCloseGuard(webWinId, () => allowClose)

    try {
      await flushPromises()
      // 1. Vetoed clear must NOT delete data or close window
      expect(await browser.clearSiteData(desktop, siteId)).toBe(false)
      expect(await useAppStorage(scopeKey, 'data').loadState('kv:items')).toBe('["milk"]')
      expect(desktop.getWindowById(webWinId)).toBeDefined()

      // 2. Approved clear stops window, clears data, rejects stale writes, and NEVER deletes drive files
      allowClose = true
      expect(await browser.clearSiteData(desktop, siteId)).toBe(true)
      expect(desktop.getWindowById(webWinId)).toBeUndefined()
      expect(await useAppStorage(scopeKey, 'data').usage()).toBe(0)
      await expect(staleHandle.saveState('kv:resurrect', 'bad')).rejects.toMatchObject({ name: 'AbortError' })
      expect(deleteFileSpy).not.toHaveBeenCalled()

      // 3. Write fresh data, then unregister with deleteSiteData: false -> data stays inspectable in knownStorageSites
      await useAppStorage(scopeKey, 'data').saveState('kv:retained', 'keep me')
      expect(await browser.unregisterWebApp(record.id, { deleteSiteData: false })).toBe(true)
      expect(desktop.apps.some(a => a.id === `webapp:${record.id}`)).toBe(false)
      expect(desktop.pinnedAppIds).not.toContain(`webapp:${record.id}`)
      expect(await useAppStorage(scopeKey, 'data').loadState('kv:retained')).toBe('keep me')
      expect(browser.knownStorageSites[siteId]).toBeDefined()
      expect(deleteFileSpy).not.toHaveBeenCalled()
    } finally {
      unregisterGuard()
      wrapper.unmount()
    }
  })
})
