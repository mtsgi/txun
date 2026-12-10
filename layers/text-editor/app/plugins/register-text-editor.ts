import TextEditor from '../components/apps/TextEditor.vue'
import { fileConditions } from '../editor/formats'

export default defineNuxtPlugin((app) => {
  // The launcher and its offline error state are available before the engine loads.
  app.vueApp.component('AppsTextEditor', TextEditor)
  const store = useDesktopStore()

  store.registerApp({
    id: 'text-editor',
    name: 'Text Editor',
    nameKey: 'apps.textEditor.name',
    icon: 'i-lucide-file-text',
    color: 'blue',
    component: 'AppsTextEditor',
    defaultWidth: 700,
    defaultHeight: 520,
    category: 'productivity',
    intents: [
      {
        actions: ['open', 'edit'],
        kind: 'file',
        ...fileConditions,
        priority: 10,
        window: 'reuse',
        batch: true
      },
      {
        actions: ['open', 'edit'],
        kind: 'text',
        window: 'reuse',
        batch: true
      }
    ]
  })
})
