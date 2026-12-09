export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'browser',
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
        urlPatterns: [
          { scheme: 'http' },
          { scheme: 'https' }
        ],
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
