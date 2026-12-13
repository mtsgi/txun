import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'dev-tools',
    package: { name: packageName, version },
    description: { ja: '開発用ツールを開く', en: 'Explore developer utilities' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'DevTools',
    nameKey: 'apps.devTools.name',
    icon: 'i-lucide-wrench',
    color: 'orange',
    component: 'AppsDevToolsApp',
    defaultWidth: 640,
    defaultHeight: 500,
    category: 'utility'
  })
})
