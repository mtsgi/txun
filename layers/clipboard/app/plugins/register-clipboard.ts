import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()
  store.registerApp({
    id: 'clipboard',
    package: { name: packageName, version },
    description: { ja: 'コピーした項目を管理する', en: 'Browse clipboard history' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Clipboard',
    nameKey: 'apps.clipboard.name',
    icon: 'i-lucide-clipboard-list',
    color: 'purple',
    component: 'AppsClipboardApp',
    defaultWidth: 780,
    defaultHeight: 540,
    category: 'utilities'
  })
})
