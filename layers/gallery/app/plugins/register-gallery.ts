import { name as packageName, version } from '../../package.json'
import { follow, updateLibrary } from '../catalog'

export default defineNuxtPlugin(() => {
  useFileSystem().subscribe((change) => {
    if ('source' in change || change.kind === 'delete')
      void updateLibrary(undefined, lib => follow(lib, change)).catch(console.error)
  })
  useDesktopStore().registerApp({
    id: 'gallery',
    package: { name: packageName, version },
    description: { ja: '写真と動画を整理する', en: 'Organize photos and videos' },
    developer: 'mtsgi',
    license: 'MIT',
    repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/',
    documentation: 'txun://docs/',
    name: 'Gallery',
    nameKey: 'apps.gallery.name',
    icon: 'i-lucide-images',
    color: 'pink',
    component: 'AppsGallery',
    defaultWidth: 970,
    defaultHeight: 660,
    category: 'media',
    intents: [
      { actions: ['open', 'view'], kind: 'directory', priority: -10, window: 'new' },
      {
        actions: ['open', 'view'],
        kind: 'file',
        extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'ico', 'mp4', 'webm', 'm4v', 'mov', 'ogv', 'mkv'],
        priority: -10,
        window: 'new'
      }
    ]
  })
})
