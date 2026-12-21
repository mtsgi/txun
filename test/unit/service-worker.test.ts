import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const workerScript = new Script(readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'))
const origin = 'https://example.test'
const legacyName = 'txunos-v1'
const cacheName = (scope: string, version = 2) => `txunos:${encodeURIComponent(scope)}:v${version}`
const absolute = (path: string) => new URL(path, origin).href
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } })

interface WorkerRequest {
  url: string
  method: string
  mode: string
}

interface WorkerEvent {
  request?: WorkerRequest
  respondWith?: (response: Promise<Response>) => void
  waitUntil: (task: Promise<unknown>) => void
}

function createCache() {
  const entries = new Map<string, Response>()
  const keyFor = (request: string | { url: string }) => typeof request === 'string' ? request : request.url
  const cache = {
    keys: async () => Array.from(entries.keys(), url => new Request(url)),
    match: vi.fn(async (request: string | { url: string }) => entries.get(keyFor(request))?.clone()),
    put: vi.fn(async (request: string | { url: string }, response: Response) => {
      entries.set(keyFor(request), response.clone())
    }),
    add: async (url: string): Promise<void> => cache.put(url, new Response(url))
  }
  return cache
}

function createCacheStorage() {
  const caches = new Map<string, ReturnType<typeof createCache>>()
  return {
    has: async (name: string) => caches.has(name),
    keys: async () => Array.from(caches.keys()),
    delete: vi.fn(async (name: string) => caches.delete(name)),
    open: async (name: string) => {
      const cache = caches.get(name) ?? createCache()
      caches.set(name, cache)
      return cache
    },
    match: async (request: string) => {
      for (const cache of caches.values()) {
        const response = await cache.match(request)
        if (response) return response
      }
    }
  }
}

function loadWorker(scope: string, caches = createCacheStorage()) {
  const listeners = new Map<string, (event: WorkerEvent) => void>()
  const network = vi.fn<(request: string | WorkerRequest, init?: RequestInit) => Promise<Response>>()
  const skipWaiting = vi.fn(async () => {})
  const claim = vi.fn(async () => {})

  workerScript.runInNewContext({
    URL,
    Request,
    Response,
    caches,
    fetch: network,
    self: {
      location: new URL(`${scope}sw.js`, origin),
      registration: { scope: absolute(scope) },
      addEventListener: (type: string, listener: (event: WorkerEvent) => void) => listeners.set(type, listener),
      skipWaiting,
      clients: { claim }
    }
  })

  function dispatch(type: string, request?: WorkerRequest) {
    const tasks: Promise<unknown>[] = []
    let response: Promise<Response> | undefined

    listeners.get(type)?.({
      request,
      respondWith: (promise) => { response = promise },
      waitUntil: task => tasks.push(task)
    })

    return { response, done: Promise.all(tasks) }
  }

  return {
    caches,
    network,
    skipWaiting,
    claim,
    install: () => dispatch('install').done,
    activate: () => dispatch('activate').done,
    request: (path: string, mode = 'same-origin', method = 'GET') => (
      dispatch('fetch', { url: absolute(path), mode, method })
    )
  }
}

describe('TxunOS service worker', () => {
  it.each([
    { scope: '/', otherScope: '/txun/' },
    { scope: '/txun/', otherScope: '/' }
  ])('migrates only $scope while $otherScope still uses the legacy worker', async ({ scope, otherScope }) => {
    const { caches, network, install, activate, skipWaiting, claim } = loadWorker(scope)
    const legacy = await caches.open(legacyName)
    const ownAsset = absolute(`${scope}_nuxt/own-old.js`)
    const otherAsset = absolute(`${otherScope}_nuxt/other-old.js`)
    const latestManifest = absolute(`${scope}_nuxt/builds/latest.json`)
    const foreignAsset = `https://another.test${scope}_nuxt/foreign.js`
    await legacy.put(ownAsset, new Response('old bundle'))
    await legacy.put(otherAsset, new Response('other scope bundle'))
    await legacy.put(absolute(scope), html('old shell'))
    await legacy.put(latestManifest, new Response('old build metadata'))
    await legacy.put(foreignAsset, new Response('cross-origin asset'))
    const legacyKeys = await legacy.keys()

    const outdated = cacheName(scope, 1)
    await caches.open(outdated)
    const preservedNames = [cacheName(otherScope, 1), cacheName(scope, 3), `${outdated}-backup`, 'other-app-v1']
    for (const name of preservedNames) {
      await (await caches.open(name)).put(ownAsset, new Response(name))
    }

    network.mockResolvedValueOnce(html('new shell'))
    await install()
    expect(network).toHaveBeenCalledWith(absolute(scope), { cache: 'reload' })
    expect(skipWaiting).toHaveBeenCalledOnce()
    expect(await caches.has(outdated)).toBe(true)
    await activate()

    const current = await caches.open(cacheName(scope))
    expect(await (await current.match(ownAsset))?.text()).toBe('old bundle')
    expect(await (await current.match(absolute(scope)))?.text()).toBe('new shell')
    for (const url of [otherAsset, latestManifest, foreignAsset]) {
      expect(await current.match(url)).toBeUndefined()
    }
    expect((await legacy.keys()).map(key => key.url)).toEqual(legacyKeys.map(key => key.url))
    expect(legacy.put).toHaveBeenCalledTimes(legacyKeys.length)
    expect(await (await legacy.match(absolute(scope)))?.text()).toBe('old shell')
    // The legacy worker does an origin-wide cache lookup when offline.
    expect(await (await caches.match(otherAsset))?.text()).toBe('other scope bundle')
    expect(caches.delete.mock.calls).toEqual([[outdated]])
    for (const name of preservedNames) {
      expect(await (await (await caches.open(name)).match(ownAsset))?.text()).toBe(name)
    }
    expect(claim).toHaveBeenCalledOnce()
  })

  it('keeps the legacy version available if installing the new shell fails', async () => {
    const { caches, network, install, skipWaiting } = loadWorker('/txun/')
    const legacy = await caches.open(legacyName)
    const shell = absolute('/txun/')
    await legacy.put(shell, html('old shell'))
    network.mockResolvedValueOnce(new Response('temporarily unavailable', { status: 503 }))

    await expect(install()).rejects.toThrow('Could not precache')
    expect(skipWaiting).not.toHaveBeenCalled()
    expect(caches.delete).not.toHaveBeenCalled()
    expect(await caches.has(cacheName('/txun/'))).toBe(false)
    expect(await (await legacy.match(shell))?.text()).toBe('old shell')
  })

  it('keeps the legacy version available if copying an existing bundle fails', async () => {
    const { caches, network, install, skipWaiting } = loadWorker('/')
    const legacy = await caches.open(legacyName)
    const asset = absolute('/_nuxt/legacy.js')
    await legacy.put(asset, new Response('old bundle'))
    legacy.match.mockRejectedValueOnce(new Error('read failed'))
    network.mockResolvedValueOnce(html('new shell'))

    await expect(install()).rejects.toThrow('read failed')
    expect(skipWaiting).not.toHaveBeenCalled()
    expect(caches.delete).not.toHaveBeenCalled()
    expect(await (await legacy.match(asset))?.text()).toBe('old bundle')
  })

  it('uses the current cache for exact offline navigation and the subpath shell for new shortcuts', async () => {
    const { caches, network, install, request } = loadWorker('/txun/')
    const shortcut = '/txun/?app=terminal'
    const otherCache = await caches.open('other-app')
    await otherCache.put(absolute(shortcut), html('unrelated page'))
    await otherCache.put(absolute('/txun/'), html('unrelated shell'))
    network.mockResolvedValueOnce(html('app shell'))
    await install()

    const visited = '/txun/?app=settings'
    network.mockResolvedValueOnce(html('visited page'))
    const online = request(visited, 'navigate')
    expect(await (await online.response)?.text()).toBe('visited page')
    await online.done

    network.mockRejectedValue(new Error('offline'))
    const exact = request(visited, 'navigate')
    const fallback = request(shortcut, 'navigate')
    expect(await (await exact.response)?.text()).toBe('visited page')
    expect(await (await fallback.response)?.text()).toBe('app shell')
    await Promise.all([exact.done, fallback.done])
    expect(await otherCache.match(absolute(visited))).toBeUndefined()
  })

  it('serves a cached asset while tracking and saving a background refresh', async () => {
    const { caches, network, request } = loadWorker('/txun/')
    const asset = '/txun/_nuxt/entry.js'
    const cache = await caches.open(cacheName('/txun/'))
    await cache.put(absolute(asset), new Response('cached'))
    const pending = Promise.withResolvers<Response>()
    network.mockReturnValueOnce(pending.promise)

    const refresh = request(asset)
    expect(await (await refresh.response)?.text()).toBe('cached')
    expect(await (await cache.match(absolute(asset)))?.text()).toBe('cached')
    pending.resolve(new Response('refreshed'))
    await refresh.done
    expect(await (await cache.match(absolute(asset)))?.text()).toBe('refreshed')
  })

  it('preserves HTTP errors and returns a network error for uncached offline assets', async () => {
    const { caches, network, request } = loadWorker('/txun/')
    const lazyAsset = '/txun/_nuxt/unvisited.js'
    const url = absolute(lazyAsset)
    await (await caches.open('unrelated')).put(url, new Response('unrelated bundle'))
    network.mockResolvedValueOnce(new Response('missing', { status: 404 }))
    const missing = request(lazyAsset)
    expect((await missing.response)?.status).toBe(404)
    await missing.done
    expect(await (await caches.open(cacheName('/txun/'))).match(url)).toBeUndefined()

    network.mockRejectedValueOnce(new Error('offline'))
    const offline = request(lazyAsset)
    expect((await offline.response)?.type).toBe('error')
    await offline.done
  })

  it('ignores out-of-scope requests and keeps handling the configured font CDNs', async () => {
    const { network, request } = loadWorker('/txun/')
    for (const [path, mode, method] of [
      ['/other/', 'navigate', 'GET'],
      ['/txun-other/_nuxt/entry.js', 'same-origin', 'GET'],
      ['/_nuxt/entry.js', 'same-origin', 'GET'],
      ['https://fonts.googleapis.com.example.test/style.css', 'cors', 'GET'],
      ['/txun/', 'navigate', 'POST']
    ] as const) {
      expect(request(path, mode, method).response).toBeUndefined()
    }
    expect(network).not.toHaveBeenCalled()

    network.mockResolvedValueOnce(new Response('font CSS'))
    const font = request('https://fonts.googleapis.com/css2', 'cors')
    expect(await (await font.response)?.text()).toBe('font CSS')
    await font.done
  })

  it.each(['/', '/txun/'])('rejects direct requests to %s__txun_site/* with 403 without caching and guards same-scope iframe navigations', async (scope) => {
    const listeners = new Map<string, (event: Record<string, unknown>) => void>()
    const caches = createCacheStorage()
    const network = vi.fn<() => Promise<Response>>()
    workerScript.runInNewContext({
      URL,
      Request,
      Response,
      caches,
      fetch: network,
      self: {
        location: new URL(`${scope}sw.js`, origin),
        registration: { scope: absolute(scope) },
        addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) => listeners.set(type, listener),
        skipWaiting: vi.fn(async () => {}),
        clients: { claim: vi.fn(async () => {}) }
      }
    })

    const fetchListener = listeners.get('fetch')!
    const sendFetch = (path: string, mode = 'navigate', destination = 'document') => {
      let resp: Promise<Response> | undefined
      fetchListener({
        request: { url: absolute(path), mode, method: 'GET', destination },
        respondWith: (p: Promise<Response>) => { resp = p },
        waitUntil: () => {}
      })
      return resp
    }

    // Direct virtual-site URL access must return 403 no-store and never touch network or cache
    const directRes = await sendFetch(`${scope}__txun_site/sess-1/index.html`, 'navigate', 'document')
    expect(directRes?.status).toBe(403)
    expect(directRes?.headers.get('cache-control')).toBe('no-store')
    expect(directRes?.headers.get('x-txun-virtual-site')).toBe('blocked')
    expect(network).not.toHaveBeenCalled()
    expect(await caches.keys()).toEqual([])

    // Same-scope iframe navigation must also be rejected with 403 as defense in depth
    const iframeNavRes = await sendFetch(`${scope}`, 'navigate', 'iframe')
    expect(iframeNavRes?.status).toBe(403)
    expect(iframeNavRes?.headers.get('cache-control')).toBe('no-store')

    // Message status responder answers only in-scope clients via transferred port
    const messageListener = listeners.get('message')!
    const inScopePost = vi.fn()
    messageListener({
      data: { type: 'txun-browser:sw-status' },
      source: { url: absolute(`${scope}index.html`) },
      ports: [{ postMessage: inScopePost }]
    })
    expect(inScopePost).toHaveBeenCalledWith({
      active: true,
      scope,
      virtualSiteGuarded: true
    })

    const foreignPost = vi.fn()
    messageListener({
      data: { type: 'txun-browser:sw-status' },
      source: { url: 'https://evil.test/index.html' },
      ports: [{ postMessage: foreignPost }]
    })
    expect(foreignPost).toHaveBeenCalledWith({
      active: false,
      scope: '',
      virtualSiteGuarded: false
    })
  })
})
