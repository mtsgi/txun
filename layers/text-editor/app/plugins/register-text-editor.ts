import { name as packageName, version } from '../../package.json'
import TextEditor from '../components/apps/TextEditor.vue'
import { fileConditions } from '../editor/formats'

export default defineNuxtPlugin((app) => {
  // The launcher and its offline error state are available before the engine loads.
  app.vueApp.component('AppsTextEditor', TextEditor)
  const store = useDesktopStore()

  store.registerApp({
    id: 'text-editor',
    package: { name: packageName, version },
    description: { ja: 'テキストを編集、保存する', en: 'Edit and save text' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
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
