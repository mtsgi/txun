import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  useDesktopStore().registerApp({
    id: 'camera',
    package: { name: packageName, version },
    description: { ja: '写真と動画を撮影する', en: 'Capture photos and videos' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Camera',
    nameKey: 'apps.camera.name',
    icon: 'i-lucide-camera',
    color: 'red',
    component: 'AppsCameraApp',
    defaultWidth: 720,
    defaultHeight: 540,
    category: 'utility'
  })
})
