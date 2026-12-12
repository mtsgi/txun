import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'sticky-notes',
    package: { name: packageName, version },
    description: { ja: '付箋にメモを残す', en: 'Keep quick notes' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Sticky Notes',
    nameKey: 'apps.stickyNotes.name',
    icon: 'i-lucide-sticky-note',
    color: 'yellow',
    component: 'AppsStickyNotes',
    defaultWidth: 700,
    defaultHeight: 500,
    category: 'productivity'
  })
})
