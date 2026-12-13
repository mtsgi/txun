import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'file-manager',
    package: { name: packageName, version },
    description: { ja: 'ドライブ上のファイルを管理する', en: 'Manage files across drives' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Files',
    nameKey: 'apps.fileManager.name',
    icon: 'i-lucide-folder',
    color: 'amber',
    component: 'AppsFileManager',
    defaultWidth: 640,
    defaultHeight: 480,
    category: 'system',
    intents: [
      {
        actions: ['open'],
        kind: 'directory',
        priority: 10,
        window: 'new',
        batch: true
      }
    ]
  })
})
