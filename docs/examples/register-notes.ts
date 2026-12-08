// docs:start register
export default defineNuxtPlugin(() => {
  useDesktopStore().registerApp({
    id: 'example-notes',
    name: 'Example Notes',
    nameKey: 'apps.exampleNotes.name',
    icon: 'i-lucide-notebook-pen',
    component: 'AppsExampleNotesApp',
    defaultWidth: 620,
    defaultHeight: 420,
    multiInstance: false,
    intents: [{ actions: ['open'], kind: 'text', window: 'reuse' }]
  })
})
// docs:end
