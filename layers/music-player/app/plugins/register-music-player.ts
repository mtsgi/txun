export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'music-player',
    name: 'Music',
    nameKey: 'apps.musicPlayer.name',
    icon: 'i-lucide-music',
    color: 'violet',
    component: 'AppsMusicPlayer',
    defaultWidth: 480,
    defaultHeight: 560,
    category: 'media',
    intents: [
      {
        actions: ['open', 'play'],
        kind: 'file',
        extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'webm'],
        mimeTypes: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/opus', 'audio/webm'],
        window: 'reuse',
        batch: true
      }
    ]
  })
})
