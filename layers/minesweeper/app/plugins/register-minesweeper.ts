import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'minesweeper',
    package: { name: packageName, version },
    description: { ja: '地雷を避けてマスを開く', en: 'Reveal safe squares' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Minesweeper',
    nameKey: 'apps.minesweeper.name',
    icon: 'i-lucide-bomb',
    color: 'red',
    component: 'AppsMinesweeper',
    defaultWidth: 400,
    defaultHeight: 500,
    category: 'game'
  })
})
