import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'browser',
    package: { name: packageName, version },
    description: { ja: 'Webページとブックマークを開く', en: 'Browse sites and keep bookmarks' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Browser',
    nameKey: 'apps.browser.name',
    icon: 'i-lucide-globe',
    color: 'sky',
    component: 'AppsBrowserApp',
    defaultWidth: 900,
    defaultHeight: 600,
    category: 'internet',
    intents: [
      {
        actions: ['open', 'view'],
        kind: 'url',
        window: 'reuse',
        batch: true
      },
      {
        actions: ['open', 'view'],
        kind: 'file',
        extensions: ['html', 'htm'],
        mimeTypes: ['text/html'],
        window: 'reuse',
        batch: true
      }
    ]
  })
})
