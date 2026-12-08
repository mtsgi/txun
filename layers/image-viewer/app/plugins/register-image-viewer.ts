export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'image-viewer',
    name: 'Image Viewer',
    nameKey: 'apps.imageViewer.name',
    icon: 'i-lucide-image',
    color: 'orange',
    component: 'AppsImageViewer',
    defaultWidth: 700,
    defaultHeight: 550,
    category: 'media',
    intents: [
      {
        actions: ['open', 'view'],
        kind: 'file',
        extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'],
        mimeTypes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'image/bmp', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/avif'],
        window: 'new',
        batch: true
      }
    ]
  })
})
