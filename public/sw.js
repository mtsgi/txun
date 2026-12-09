const APP_ROOT = new URL(self.registration.scope)
const CACHE_VERSION = 2
const CACHE_PREFIX = `txunos:${encodeURIComponent(APP_ROOT.pathname)}:v`
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`
const LEGACY_CACHE_NAME = 'txunos-v1'
const NUXT_ASSET_PATH = `${APP_ROOT.pathname}_nuxt/`
const DEVELOPER_DOCS_DATA_PATH = `${APP_ROOT.pathname}developer-docs/`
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

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  const isNavigation = request.mode === 'navigate'
  const inScope = url.origin === APP_ROOT.origin && url.pathname.startsWith(APP_ROOT.pathname)
  const isDeveloperDocsData = inScope && url.pathname.startsWith(DEVELOPER_DOCS_DATA_PATH)
  const isAppAsset = inScope && !isDeveloperDocsData && (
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
