import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'browser',
    package: { name: packageName, version },
    description: { ja: 'Web閲覧・ローカルサイト実行・独立Webアプリ基盤', en: 'Browse sites, run local web projects, and launch Web Apps' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Browser',
    nameKey: 'apps.browser.name',
    icon: 'i-lucide-globe',
    color: 'sky',
    component: 'AppsBrowserApp',
    defaultWidth: 960,
    defaultHeight: 640,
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
      },
      {
        actions: ['open', 'view'],
        kind: 'directory',
        priority: -10,
        window: 'reuse',
        batch: true
      }
    ]
  })
})
