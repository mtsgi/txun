import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDesktopStore, useFileSystemStore } from '#imports'
import BrowserLocalFrame from '#layers/txunos-browser/app/components/browser/BrowserLocalFrame.vue'
import { createLocalTab, useBrowserStore } from '#layers/txunos-browser/app/stores/browser'
import type { BuiltPagePayload } from '#layers/txunos-browser/app/runtime/virtual-server'
import { makeLocalSiteId } from '#layers/txunos-browser/app/utils/address'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makePayload(title: string, resolvedPath = '/index.html', isFallbackHtml = false): BuiltPagePayload {
  return {
    status: 200,
    resolvedPath,
    is404: false,
    isFallbackHtml,
    title,
    headHtml: '',
    htmlAttributes: { lang: 'en' },
    bodyAttributes: {},
    bodyHtml: `<h1>${title}</h1>`,
    stylesheets: [],
    scripts: [],
    modules: {},
    assets: [],
    staticDataUrls: {},
    diagnostics: []
  }
}

describe('BrowserLocalFrame async load races and SPA entryPage separation', () => {
  let desktop: ReturnType<typeof useDesktopStore>
  let browser: ReturnType<typeof useBrowserStore>
  let fs: ReturnType<typeof useFileSystemStore>
  const rootRef = { mountId: 'txunos-default', path: '/spa-app' }
  const siteId = makeLocalSiteId(rootRef.mountId, rootRef.path)

  beforeEach(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    vi.stubGlobal('IDBKeyRange', IDBKeyRange)
    desktop = useDesktopStore()
    browser = useBrowserStore()
    fs = useFileSystemStore()
    browser.isInitialized = false
    browser.projects = []
    browser.webApps = []
    browser.sitePermissions = {}
    browser.permissionGenerations = {}
    browser.windowBuckets = {}
    browser.savedSession = null
    browser.closedTabs = []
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
    await browser.initialize()
  })

  afterEach(() => {
    for (const win of desktop.windows.slice()) desktop.closeWindow(win.id)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('isolates per-load ownership across continuous page transitions, newer-finishing-first, and stale-load-failing-last', async () => {
    const server = browser.getVirtualServer()
    const calls: Array<{ sessionId: string, generation: number, pagePath: string, deferred: Deferred<BuiltPagePayload> }> = []
    vi.spyOn(server, 'buildPagePayload').mockImplementation((sessionId, generation, pagePath) => {
      const deferred = createDeferred<BuiltPagePayload>()
      calls.push({ sessionId, generation, pagePath, deferred })
      return deferred.promise
    })

    const wrapper = await mountSuspended(BrowserLocalFrame, {
      props: {
        windowId: 'win-race',
        tabId: 'tab-race',
        rootRef,
        pagePath: '/page-1',
        entryPage: '/app/shell.html',
        mode: 'spa',
        revision: 1,
        visible: true
      }
    })

    try {
      await vi.waitFor(() => expect(calls).toHaveLength(1))
      const firstCall = calls[0]!

      // Rapid navigation to /page-2 while /page-1 is still in flight
      await wrapper.setProps({ pagePath: '/page-2' })
      await vi.waitFor(() => expect(calls).toHaveLength(2))
      const secondCall = calls[1]!

      // First session was already revoked when second load began
      expect(server.isSessionValid(firstCall.sessionId, firstCall.generation)).toBe(false)
      expect(server.isSessionValid(secondCall.sessionId, secondCall.generation)).toBe(true)

      // Newer load (/page-2) finishes FIRST
      secondCall.deferred.resolve(makePayload('Page Two', '/app/shell.html', true))
      await flushPromises()

      expect(wrapper.emitted('title')?.at(-1)).toEqual(['Page Two'])
      const iframeBefore = wrapper.get('iframe').attributes('srcdoc') ?? ''
      expect(iframeBefore).toContain('Page Two')
      expect(iframeBefore).toContain('documentBasePath&quot;:&quot;/app/shell.html&quot;')

      // Older load (/page-1) finishes LATE -> must NOT tear down Page Two's session or overwrite title/srcdoc
      firstCall.deferred.resolve(makePayload('Stale Page One', '/app/shell.html', true))
      await flushPromises()

      expect(server.isSessionValid(secondCall.sessionId, secondCall.generation)).toBe(true)
      expect(wrapper.emitted('title')?.at(-1)).toEqual(['Page Two'])
      expect(wrapper.get('iframe').attributes('srcdoc')).toContain('Page Two')

      // Trigger load 3 (slow), then load 4 (fast succeeds), then load 3 FAILS late
      await wrapper.setProps({ pagePath: '/page-3' })
      await vi.waitFor(() => expect(calls).toHaveLength(3))
      const thirdCall = calls[2]!

      await wrapper.setProps({ pagePath: '/page-4' })
      await vi.waitFor(() => expect(calls).toHaveLength(4))
      const fourthCall = calls[3]!

      fourthCall.deferred.resolve(makePayload('Page Four', '/app/shell.html', true))
      await flushPromises()
      expect(wrapper.get('iframe').attributes('srcdoc')).toContain('Page Four')

      // Stale load 3 rejects AFTER load 4 succeeded -> must NOT show error screen or revoke load 4!
      thirdCall.deferred.reject(new Error('Stale read failure'))
      await flushPromises()

      expect(server.isSessionValid(fourthCall.sessionId, fourthCall.generation)).toBe(true)
      expect(wrapper.text()).not.toContain('Stale read failure')
      expect(wrapper.find('iframe').exists()).toBe(true)
      expect(wrapper.get('iframe').attributes('srcdoc')).toContain('Page Four')
    } finally {
      wrapper.unmount()
    }
  })

  it('handles continuous live reloads, permission change during load, site reset during load, and suspend/unmount during load', async () => {
    const server = browser.getVirtualServer()
    const calls: Array<{ sessionId: string, generation: number, deferred: Deferred<BuiltPagePayload> }> = []
    vi.spyOn(server, 'buildPagePayload').mockImplementation((sessionId, generation) => {
      const deferred = createDeferred<BuiltPagePayload>()
      calls.push({ sessionId, generation, deferred })
      return deferred.promise
    })

    const wrapper = await mountSuspended(BrowserLocalFrame, {
      props: {
        windowId: 'win-race-2',
        tabId: 'tab-race-2',
        rootRef,
        pagePath: '/dashboard',
        entryPage: '/index.html',
        mode: 'spa',
        revision: 1,
        visible: true
      }
    })

    try {
      // 1. Continuous live reloads (rev 1 -> 2 -> 3)
      await vi.waitFor(() => expect(calls).toHaveLength(1))
      await wrapper.setProps({ revision: 2 })
      await vi.waitFor(() => expect(calls).toHaveLength(2))
      await wrapper.setProps({ revision: 3 })
      await vi.waitFor(() => expect(calls).toHaveLength(3))

      calls[2]!.deferred.resolve(makePayload('Rev 3'))
      await flushPromises()
      calls[0]!.deferred.resolve(makePayload('Rev 1'))
      calls[1]!.deferred.reject(new Error('Rev 2 failed'))
      await flushPromises()

      expect(server.isSessionValid(calls[0]!.sessionId, calls[0]!.generation)).toBe(false)
      expect(server.isSessionValid(calls[1]!.sessionId, calls[1]!.generation)).toBe(false)
      expect(server.isSessionValid(calls[2]!.sessionId, calls[2]!.generation)).toBe(true)
      expect(wrapper.get('iframe').attributes('srcdoc')).toContain('Rev 3')

      // 2. Permission change during in-flight load
      await wrapper.setProps({ revision: 4 })
      await vi.waitFor(() => expect(calls).toHaveLength(4))
      const prePermCall = calls[3]!
      await browser.updateSitePermissions(siteId, 'local', { allowedOrigins: ['https://api.example.test'] })
      await vi.waitFor(() => expect(calls).toHaveLength(5))
      const postPermCall = calls[4]!
      expect(postPermCall.generation).toBeGreaterThan(prePermCall.generation)

      // Pre-permission load resolves late -> ignored
      prePermCall.deferred.resolve(makePayload('Pre Perm'))
      postPermCall.deferred.resolve(makePayload('Post Perm'))
      await flushPromises()
      expect(wrapper.get('iframe').attributes('srcdoc')).toContain('Post Perm')
      expect(server.isSessionValid(prePermCall.sessionId, prePermCall.generation)).toBe(false)
      expect(server.isSessionValid(postPermCall.sessionId, postPermCall.generation)).toBe(true)

      // 3. Site data deletion (clearSiteData) during in-flight load -> must invalidate & never resurrect iframe
      const beforeResetCount = calls.length
      await wrapper.setProps({ revision: 5 })
      await vi.waitFor(() => expect(calls.length).toBeGreaterThan(beforeResetCount))
      const resetCall = calls.at(-1)!

      const cleared = await browser.clearSiteData(desktop, siteId)
      expect(cleared).toBe(true)
      expect(server.isSessionValid(resetCall.sessionId, resetCall.generation)).toBe(false)

      resetCall.deferred.resolve(makePayload('Resurrected After Reset'))
      await flushPromises()
      expect(wrapper.find('iframe').exists()).toBe(false)

      // 4. Suspend during in-flight load -> must invalidate & never mount iframe
      const beforeSuspendCount = calls.length
      await wrapper.setProps({ revision: 6 })
      await vi.waitFor(() => expect(calls.length).toBeGreaterThan(beforeSuspendCount))
      const suspendCall = calls.at(-1)!
      await wrapper.setProps({ suspended: true })
      await flushPromises()

      suspendCall.deferred.resolve(makePayload('Resurrected After Suspend'))
      await flushPromises()
      expect(server.isSessionValid(suspendCall.sessionId, suspendCall.generation)).toBe(false)
      expect(wrapper.find('iframe').exists()).toBe(false)

      // 5. Unmount during in-flight load -> must invalidate & never resurrect session
      const beforeUnmountCount = calls.length
      await wrapper.setProps({ suspended: false, revision: 7 })
      await vi.waitFor(() => expect(calls.length).toBeGreaterThan(beforeUnmountCount))
      const unmountCall = calls.at(-1)!
      wrapper.unmount()

      unmountCall.deferred.resolve(makePayload('After Unmount'))
      await flushPromises()
      expect(server.isSessionValid(unmountCall.sessionId, unmountCall.generation)).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('passes entryPage independently from pagePath and preserves localEntryPage across duplicate, window move, closed-tab restore, and session restore', async () => {
    const server = browser.getVirtualServer()
    const createSpy = vi.spyOn(server, 'createSession')
    vi.spyOn(server, 'buildPagePayload').mockResolvedValue(makePayload('SPA Deep Route', '/app/main.html', true))

    const wrapper = await mountSuspended(BrowserLocalFrame, {
      props: {
        windowId: 'win-spa',
        tabId: 'tab-spa',
        rootRef,
        pagePath: '/users/42/profile',
        entryPage: '/app/main.html',
        mode: 'spa',
        revision: 1,
        visible: true
      }
    })
    try {
      await flushPromises()
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
        entryPage: '/app/main.html',
        mode: 'spa'
      }))
    } finally {
      wrapper.unmount()
    }

    // Store preservation across duplicate, cross-window move, reopen closed, and session restore
    const appMeta = desktop.apps.find(a => a.id === 'browser')!
    const winA = desktop.openWindow(appMeta, {}, true)
    const winB = desktop.openWindow(appMeta, {}, true)

    const tab = createLocalTab({
      rootRef,
      pagePath: '/users/42/profile',
      entryPage: '/app/main.html',
      mode: 'spa',
      title: 'SPA Profile'
    })
    expect(tab.localPage).toBe('/users/42/profile')
    expect(tab.localEntryPage).toBe('/app/main.html')

    browser.registerWindowBucket(winA, [tab], tab.id)
    browser.registerWindowBucket(winB)

    const dup = browser.duplicateTab(winA, tab.id)
    expect(dup?.localPage).toBe('/users/42/profile')
    expect(dup?.localEntryPage).toBe('/app/main.html')

    expect(browser.moveTabToWindow(winA, dup!.id, winB)).toBe(true)
    const moved = browser.getWindowBucket(winB).tabs.find(t => t.id === dup!.id)
    expect(moved?.localPage).toBe('/users/42/profile')
    expect(moved?.localEntryPage).toBe('/app/main.html')

    browser.pushClosedTab(tab)
    const reopened = browser.popClosedTab()
    expect(reopened?.localPage).toBe('/users/42/profile')
    expect(reopened?.localEntryPage).toBe('/app/main.html')

    await browser.persistSessionNow()
    const winC = desktop.openWindow(appMeta, {}, true)
    const restored = browser.restorePreviousSessionForWindow(winC)
    const restoredSpa = restored?.find(t => t.localPage === '/users/42/profile')
    expect(restoredSpa?.localEntryPage).toBe('/app/main.html')
  })
})
