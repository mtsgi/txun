const APP_ROOT = new URL(self.registration.scope)
const CACHE_VERSION = 2
const CACHE_PREFIX = `txunos:${encodeURIComponent(APP_ROOT.pathname)}:v`
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`
const LEGACY_CACHE_NAME = 'txunos-v1'
const NUXT_ASSET_PATH = `${APP_ROOT.pathname}_nuxt/`
const VIRTUAL_SITE_PREFIX = `${APP_ROOT.pathname}__txun_site/`
const OPTIONAL_ASSETS = ['favicon.png', 'icon.png', 'logo.png', 'manifest.webmanifest']
  .map(path => new URL(path, APP_ROOT).href)

async function migrateLegacyAssets(cache) {
  if (!await caches.has(LEGACY_CACHE_NAME)) return

  // Older registrations on this origin can still be using this shared cache.
  const legacyCache = await caches.open(LEGACY_CACHE_NAME)
  for (const request of await legacyCache.keys()) {
    const url = new URL(request.url)
    if (url.origin === APP_ROOT.origin
      && url.pathname.startsWith(NUXT_ASSET_PATH)
      && url.pathname !== `${NUXT_ASSET_PATH}builds/latest.json`) {
      const response = await legacyCache.match(request)
      if (response) await cache.put(request, response)
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await fetch(APP_ROOT.href, { cache: 'reload' })
    if (shell.status !== 200 || !shell.headers.get('content-type')?.includes('text/html')) {
      throw new Error('[SW] Could not precache the TxunOS app shell')
    }

    const cache = await caches.open(CACHE_NAME)
    await cache.put(APP_ROOT.href, shell)
    await migrateLegacyAssets(cache)
    await Promise.allSettled(OPTIONAL_ASSETS.map(url => cache.add(url)))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys()
    const outdatedCaches = cacheNames.filter((name) => {
      const version = name.slice(CACHE_PREFIX.length)
      return name.startsWith(CACHE_PREFIX) && /^[1-9]\d*$/.test(version) && Number(version) < CACHE_VERSION
    })

    await Promise.all(outdatedCaches.map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

function fetchAndCache(event, cache) {
  const network = fetch(event.request).then(response => ({
    response,
    copy: response.status === 200 ? response.clone() : undefined
  }))

  event.waitUntil(network.then(async ({ copy }) => {
    if (copy) await (await cache)?.put(event.request, copy)
  }).catch(() => {
    // Cache writes are best effort. The fetch handler selects the response.
  }))

  return network.then(({ response }) => response).catch(() => undefined)
}

function forbiddenVirtualSiteResponse() {
  return new Response('Direct access to reserved TxunOS virtual site routes is forbidden.', {
    status: 403,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Txun-Virtual-Site': 'blocked'
    }
  })
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  const inScope = url.origin === APP_ROOT.origin && url.pathname.startsWith(APP_ROOT.pathname)

  // Always block direct/unauthorized access to reserved virtual site routes
  // and never fall back to the TxunOS app shell or store them in PWA caches.
  if (url.origin === APP_ROOT.origin && url.pathname.startsWith(VIRTUAL_SITE_PREFIX)) {
    event.respondWith(Promise.resolve(forbiddenVirtualSiteResponse()))
    return
  }

  if (request.method !== 'GET') return

  const isNavigation = request.mode === 'navigate'
  // Defense-in-depth: refuse framing TxunOS shell navigations inside iframes.
  if (isNavigation && inScope && request.destination === 'iframe') {
    event.respondWith(Promise.resolve(new Response('Framing the TxunOS shell is not allowed.', {
      status: 403,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    })))
    return
  }

  const isAppAsset = inScope && (
    url.pathname.startsWith(NUXT_ASSET_PATH)
    || /\.(png|jpg|svg|css|js|woff2|json)$/.test(url.pathname)
    || OPTIONAL_ASSETS.includes(url.href)
  )
  const isFontCdn = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com'
  const shouldHandle = isNavigation ? inScope : isAppAsset || isFontCdn
  if (!shouldHandle) return

  const cache = caches.open(CACHE_NAME).catch(() => undefined)
  const match = key => cache.then(current => current?.match(key)).catch(() => undefined)

  if (isNavigation) {
    const network = fetchAndCache(event, cache)
    event.respondWith(network.then(async response => (
      response ?? await match(request) ?? await match(APP_ROOT.href) ?? Response.error()
    )))
  } else {
    const cached = match(request)
    const network = fetchAndCache(event, cache)
    event.respondWith(cached.then(async response => (
      response ?? await network ?? Response.error()
    )))
  }
})

// Report readiness through the existing scope cache after the Docs app has
// loaded its own display dependencies. Normal request and cache policy stays
// the same for every client.
self.addEventListener('message', (event) => {
  const port = event.ports?.[0]
  if (!port) return
  const source = event.source?.url
  const trustedSource = typeof source === 'string' && source.startsWith(APP_ROOT.href)

  if (event.data?.type === 'txun-browser:sw-status') {
    port.postMessage(trustedSource
      ? { active: true, scope: APP_ROOT.pathname, virtualSiteGuarded: true }
      : { active: false, scope: '', virtualSiteGuarded: false })
    return
  }

  if (event.data?.type !== 'txun-docs:check-shell') return
  const assets = event.data.assets
  const prefix = new URL('_nuxt/', APP_ROOT).href
  const valid = trustedSource
    && Array.isArray(assets) && assets.length > 0 && assets.length <= 512
    && assets.every(url => typeof url === 'string' && url.startsWith(prefix)
      && /\.(js|css|woff2)$/.test(new URL(url).pathname))
  event.waitUntil((async () => {
    if (!valid || !await caches.has(CACHE_NAME)) return false
    const cache = await caches.open(CACHE_NAME)
    const keys = [APP_ROOT.href, ...assets]
    return (await Promise.all(keys.map(key => cache.match(key)))).every(Boolean)
  })().catch(() => false).then(ready => port.postMessage(ready)))
})
