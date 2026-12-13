import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'terminal',
    package: { name: packageName, version },
    description: { ja: 'コマンドで操作する', en: 'Run shell commands' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Terminal',
    nameKey: 'apps.terminal.name',
    icon: 'i-lucide-terminal',
    color: 'green',
    component: 'AppsTerminalApp',
    defaultWidth: 700,
    defaultHeight: 440,
    category: 'system',
    intents: [
      {
        actions: ['open'],
        kind: 'directory',
        window: 'new'
      }
    ]
  })
})
