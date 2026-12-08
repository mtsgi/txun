function wait(ms: number): Promise<undefined> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function getController(scope: URL): Promise<ServiceWorker | undefined> {
  if (!navigator.serviceWorker) return
  const registration = await Promise.race([navigator.serviceWorker.ready, wait(5000)])
  if (registration?.scope !== scope.href) return
  for (let attempt = 0; attempt < 10; attempt++) {
    const controller = navigator.serviceWorker.controller
    if (controller === registration.active && controller) return controller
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

/** 既存の PWA キャッシュで再起動に必要な同一スコープのファイルを確認する。 */
export async function prepareDocsShell(scope: URL, loadTranslations: () => Promise<unknown>): Promise<boolean> {
  const worker = await getController(scope)
  if (!worker) return false
  await loadTranslations()
  const prefix = new URL('_nuxt/', scope).href
  const assets = [...new Set([
    ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'), element => element.src),
    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[href]'), element => element.href),
    ...performance.getEntriesByType('resource').map(entry => entry.name)
  ].filter(url => url.startsWith(prefix) && /\.(js|css|woff2)$/.test(new URL(url).pathname)))]

  if (!assets.some(url => new URL(url).pathname.endsWith('.js'))) return false
  if (await confirmAssets(worker, assets)) return true
  await Promise.all(assets.map(url => fetch(url, { signal: AbortSignal.timeout(10000) }).then((response) => {
    if (!response.ok) throw new Error('Could not load a required documentation display asset')
  })))
  for (let attempt = 0; attempt < 6; attempt++) {
    if (await confirmAssets(worker, assets)) return true
    await wait(120)
  }
  return false
}
