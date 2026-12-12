import { name as packageName, version } from '../../package.json'

const extensions = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'opus']
const sharedExtensions = ['ogg', 'webm']
const mimeTypes = ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/opus', 'audio/webm']
const delivery = {
  kind: 'file' as const,
  window: 'reuse' as const,
  batch: true
}

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'music-player',
    package: { name: packageName, version },
    description: { ja: '音楽を再生する', en: 'Play audio files' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Music',
    nameKey: 'apps.musicPlayer.name',
    icon: 'i-lucide-music',
    color: 'violet',
    component: 'AppsMusicPlayer',
    defaultWidth: 480,
    defaultHeight: 560,
    category: 'media',
    intents: [
      { ...delivery, actions: ['open'], extensions: [...extensions, ...sharedExtensions], mimeTypes },
      { ...delivery, actions: ['play'], extensions, mimeTypes },
      {
        ...delivery,
        actions: ['play'],
        extensions: sharedExtensions,
        extensionMimeTypes: ['audio/*']
      }
    ]
  })
})
