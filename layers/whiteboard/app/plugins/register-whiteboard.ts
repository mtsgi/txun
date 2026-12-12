import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'whiteboard',
    package: { name: packageName, version },
    description: { ja: '自由に絵や図を描く', en: 'Draw and sketch' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Whiteboard',
    nameKey: 'apps.whiteboard.name',
    icon: 'i-lucide-palette',
    color: 'sky',
    component: 'AppsWhiteboardApp',
    defaultWidth: 960,
    defaultHeight: 680,
    category: 'productivity'
  })
})
