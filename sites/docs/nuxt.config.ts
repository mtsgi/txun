import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = (name: string): string => fileURLToPath(new URL(name, import.meta.url))
const dist = '../../packages/docs-engine/dist/'
const routes: string[] = JSON.parse(readFileSync(path(dist + 'routes.json'), 'utf8'))
const siteUrl: string = JSON.parse(readFileSync(path(dist + 'origin.json'), 'utf8'))

export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  devtools: { enabled: false },
  app: {
    head: {
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#18181b' }
      ],
      link: [{ rel: 'icon', type: 'image/png', href: '/favicon.png' }]
    }
  },
  css: ['~/assets/css/main.css'],
  ui: { fonts: false },
  runtimeConfig: {
    public: {
      siteUrl,
      repoUrl: 'https://github.com/mtsgi/txun'
    }
  },
  alias: {
    '@docs-engine-runtime': path('../../packages/docs-engine/viewer'),
    '#docs-bundle': path(dist + 'site-bundle.json')
  },
  compatibilityDate: '2025-01-15',
  nitro: {
    publicAssets: [{ dir: path(dist + 'site-public/'), baseURL: '/' }],
    prerender: { routes, crawlLinks: false, failOnError: true }
  },
  icon: {
    clientBundle: {
      icons: [
        'lucide:alert-circle',
        'lucide:arrow-left',
        'lucide:arrow-right',
        'lucide:book-open',
        'lucide:check',
        'lucide:chef-hat',
        'lucide:chevron-right',
        'lucide:clipboard-check',
        'lucide:code-2',
        'lucide:compass',
        'lucide:copy',
        'lucide:github',
        'lucide:globe',
        'lucide:languages',
        'lucide:list',
        'lucide:menu',
        'lucide:moon',
        'lucide:rocket',
        'lucide:search',
        'lucide:sun',
        'lucide:x'
      ]
    }
  }
})
