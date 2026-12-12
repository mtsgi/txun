import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'clock',
    package: { name: packageName, version },
    description: { ja: '時刻とタイマーを確認する', en: 'View clocks and timers' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Clock',
    nameKey: 'apps.clock.name',
    icon: 'i-lucide-clock',
    color: 'teal',
    component: 'AppsClockApp',
    defaultWidth: 380,
    defaultHeight: 440,
    category: 'utility'
  })
})
