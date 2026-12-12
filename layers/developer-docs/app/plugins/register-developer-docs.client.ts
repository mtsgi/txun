import { name as packageName, version } from '../../package.json'
import DeveloperDocsApp from '../components/apps/DeveloperDocsApp.vue'

export default defineNuxtPlugin((nuxtApp) => {
  // レンダラーをシェルの依存に含め、文書データは初回アプリ起動まで取得しない。
  nuxtApp.vueApp.component('AppsDeveloperDocsApp', DeveloperDocsApp)
  useDesktopStore().registerApp({
    id: 'developer-docs',
    package: { name: packageName, version },
    description: { ja: 'APIとガイドをオフラインで読む', en: 'Read offline guides and API references' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Developer Docs',
    nameKey: 'apps.developerDocs.name',
    icon: 'i-lucide-book-open',
    color: 'emerald',
    category: 'developer',
    component: 'AppsDeveloperDocsApp',
    defaultWidth: 1060,
    defaultHeight: 720,
    multiInstance: false,
    intents: [{
      actions: ['open'],
      kind: 'url',
      urls: [{ scheme: 'txun', host: 'docs' }],
      window: 'reuse'
    }]
  })
})
