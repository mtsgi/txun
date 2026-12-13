import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'calendar',
    package: { name: packageName, version },
    description: { ja: '予定を管理する', en: 'Plan events' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Calendar',
    nameKey: 'apps.calendar.name',
    icon: 'i-lucide-calendar',
    color: 'indigo',
    component: 'AppsCalendarApp',
    defaultWidth: 700,
    defaultHeight: 550,
    category: 'productivity'
  })
})
