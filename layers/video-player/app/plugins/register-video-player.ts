import { name as packageName, version } from '../../package.json'

const extensions = ['mp4', 'm4v', 'ogv', 'mov', 'mkv']
const sharedExtensions = ['ogg', 'webm']
const mimeTypes = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-matroska']
const delivery = {
  kind: 'file' as const,
  window: 'new' as const,
  priority: 10
}

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'video-player',
    package: { name: packageName, version },
    description: { ja: '動画を再生する', en: 'Play video files' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Video',
    nameKey: 'apps.videoPlayer.name',
    icon: 'i-lucide-video',
    color: 'purple',
    component: 'AppsVideoPlayer',
    defaultWidth: 800,
    defaultHeight: 560,
    category: 'media',
    intents: [
      { ...delivery, actions: ['open'], extensions: [...extensions, ...sharedExtensions], mimeTypes },
      { ...delivery, actions: ['play'], extensions, mimeTypes },
      {
        ...delivery,
        actions: ['play'],
        extensions: sharedExtensions,
        extensionMimeTypes: ['video/*']
      }
    ]
  })
})
