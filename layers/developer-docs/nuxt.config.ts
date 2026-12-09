import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  $meta: {
    description: 'TxunOS Developer Docs',
    name: 'txunos-developer-docs',
    version: '1.0.0'
  },
  nitro: {
    publicAssets: [{
      dir: fileURLToPath(new URL('./generated/public/', import.meta.url)),
      baseURL: '/developer-docs'
    }]
  },
  i18n: {
    locales: [
      { code: 'ja', file: 'ja.json', name: '日本語' },
      { code: 'en', file: 'en.json', name: 'English' }
    ]
  },
  icon: {
    clientBundle: {
      icons: [
        'lucide:alert-circle',
        'lucide:alert-triangle',
        'lucide:arrow-left',
        'lucide:arrow-right',
        'lucide:book-open',
        'lucide:check',
        'lucide:check-circle-2',
        'lucide:chef-hat',
        'lucide:chevron-right',
        'lucide:clipboard-check',
        'lucide:cloud-off',
        'lucide:code-2',
        'lucide:compass',
        'lucide:copy',
        'lucide:file-question',
        'lucide:globe',
        'lucide:home',
        'lucide:list',
        'lucide:loader-circle',
        'lucide:panel-left',
        'lucide:refresh-cw',
        'lucide:search',
        'lucide:triangle-alert',
        'lucide:wifi-off',
        'lucide:x'
      ]
    }
  }
})
