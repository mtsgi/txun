import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = (name: string): string => fileURLToPath(new URL(name, import.meta.url))
const routes: string[] = JSON.parse(readFileSync(new URL('../../packages/docs-engine/dist/routes.json', import.meta.url), 'utf8'))

export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  ui: { fonts: false },
  runtimeConfig: {
    public: {
      docsSiteUrl: process.env.NUXT_PUBLIC_DOCS_SITE_URL || process.env.CF_PAGES_URL || 'http://localhost:3000'
    }
  },
  alias: {
    '#docs-engine': path('../../packages/docs-engine/viewer'),
    '#docs-bundle': path('../../packages/docs-engine/dist/bundle.json')
  },
  compatibilityDate: '2025-01-15',
  nitro: {
    prerender: { routes, crawlLinks: false, failOnError: true }
  }
})
