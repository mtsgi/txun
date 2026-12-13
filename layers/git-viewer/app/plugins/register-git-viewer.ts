import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const desktopStore = useDesktopStore()

  desktopStore.registerApp({
    id: 'git-viewer',
    package: { name: packageName, version },
    description: { ja: 'Gitリポジトリを閲覧する', en: 'Explore Git repositories' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Git Viewer',
    nameKey: 'apps.gitViewer.name',
    icon: 'i-lucide-git-branch',
    color: 'orange',
    component: 'AppsGitViewer',
    defaultWidth: 960,
    defaultHeight: 640,
    category: 'development',
    intents: [
      {
        actions: ['open'],
        kind: 'directory',
        window: 'new'
      }
    ]
  })
})
