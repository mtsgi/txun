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
  }
})
