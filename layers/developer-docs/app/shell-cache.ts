function wait(ms: number): Promise<undefined> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function getRegistration(scope: URL): Promise<ServiceWorkerRegistration | undefined> {
  const worker = navigator.serviceWorker
  if (!worker) return
  const registration = await worker.getRegistration(scope.href) ?? await Promise.race([worker.ready, wait(5000)])
  return registration?.scope === scope.href ? registration : undefined
}

async function getController(registration: ServiceWorkerRegistration): Promise<ServiceWorker | undefined> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const controller = navigator.serviceWorker.controller
    if (controller && controller === registration.active) return controller
    await wait(100)
  }
}

function confirmAssets(worker: ServiceWorker, assets: string[]): Promise<boolean> {
  const channel = new MessageChannel()
  const answer = new Promise<boolean>((resolve) => {
    channel.port1.onmessage = event => resolve(event.data === true)
    worker.postMessage({ type: 'txun-docs:check-shell', assets }, [channel.port2])
  })
  return Promise.race([answer, wait(1000)]).then(ready => ready === true).finally(() => channel.port1.close())
}

export type DocsShellStatus = 'ready' | 'unavailable' | 'failed'

/** 既存の PWA キャッシュで再起動に必要な同一スコープのファイルを確認する。 */
export async function prepareDocsShell(scope: URL, loadTranslations: () => Promise<unknown>): Promise<DocsShellStatus> {
  const registration = await getRegistration(scope)
  if (!registration) return 'unavailable'
  const worker = await getController(registration)
  if (!worker) return 'failed'
  await loadTranslations()
  const prefix = new URL('_nuxt/', scope).href
  const assets = [...new Set([
    ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'), element => element.src),
    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[href]'), element => element.href),
    ...performance.getEntriesByType('resource').map(entry => entry.name)
  ].filter(url => url.startsWith(prefix) && /\.(js|css|woff2)$/.test(new URL(url).pathname)))]

  if (!assets.some(url => new URL(url).pathname.endsWith('.js'))) return 'failed'
  if (await confirmAssets(worker, assets)) return 'ready'
  await Promise.all(assets.map(url => fetch(url, { signal: AbortSignal.timeout(10000) }).then((response) => {
    if (!response.ok) throw new Error('Could not load a required documentation display asset')
  })))
  for (let attempt = 0; attempt < 6; attempt++) {
    if (await confirmAssets(worker, assets)) return 'ready'
    await wait(120)
  }
  return 'failed'
}
