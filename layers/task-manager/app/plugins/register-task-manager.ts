import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'task-manager',
    package: { name: packageName, version },
    description: { ja: '実行中のウィンドウを管理する', en: 'Inspect running windows' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Task Manager',
    nameKey: 'apps.taskManager.name',
    icon: 'i-lucide-activity',
    color: 'emerald',
    component: 'AppsTaskManager',
    defaultWidth: 640,
    defaultHeight: 480,
    category: 'system'
  })
})
