export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'video-player',
    name: 'Video',
    nameKey: 'apps.videoPlayer.name',
    icon: 'i-lucide-video',
    color: 'purple',
    component: 'AppsVideoPlayer',
    defaultWidth: 800,
    defaultHeight: 560,
    category: 'media',
    intents: [
      {
        actions: ['open', 'play'],
        kind: 'file',
        extensions: ['mp4', 'webm', 'ogg', 'm4v', 'ogv', 'mov', 'mkv'],
        mimeTypes: ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-matroska'],
        priority: 10,
        window: 'new'
      }
    ]
  })
})
