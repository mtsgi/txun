import { name as packageName, version } from '../../package.json'

export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'calculator',
    package: { name: packageName, version },
    description: { ja: '数式を計算する', en: 'Evaluate expressions' },
    developer: 'mtsgi', license: 'MIT', repository: 'https://github.com/mtsgi/txun',
    website: 'https://mtsgi.github.io/txun/', documentation: 'txun://docs/',
    name: 'Calculator',
    nameKey: 'apps.calculator.name',
    icon: 'i-lucide-calculator',
    color: 'rose',
    component: 'AppsCalculatorApp',
    defaultWidth: 320,
    defaultHeight: 480,
    category: 'utility'
  })
})
