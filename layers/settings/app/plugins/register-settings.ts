import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'settings',
    package: { name: packageName, version },
    description: { ja: 'デスクトップとアプリを設定する', en: 'Configure the desktop and apps' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Settings',
    nameKey: 'apps.settings.name',
    icon: 'i-lucide-settings',
    color: 'violet',
    component: 'AppsSettingsApp',
    defaultWidth: 560,
    defaultHeight: 480,
    category: 'system',
    intents: [{ kind: 'file', actions: ['wallpaper'], mimeTypes: ['image/*'], window: 'reuse' }]
  })
})
