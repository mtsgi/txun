export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'developer-docs',
    name: 'Developer Docs',
    nameKey: 'apps.developerDocs.name',
    icon: 'i-lucide-book-open',
    color: 'indigo',
    component: 'AppsDeveloperDocsApp',
    defaultWidth: 1080,
    defaultHeight: 720,
    category: 'utility',
    intents: [
      {
        actions: ['open', 'view'],
        kind: 'url',
        urlPatterns: [
          { scheme: 'txun', host: 'docs' }
        ],
        window: 'reuse'
      }
    ]
  })
})
