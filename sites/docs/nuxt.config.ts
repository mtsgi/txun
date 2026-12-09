import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const siteDir = path.dirname(fileURLToPath(import.meta.url))
const routesPath = path.join(siteDir, '.generated/docs-data/routes.json')
const prerenderRoutes: string[] = fs.existsSync(routesPath)
  ? JSON.parse(fs.readFileSync(routesPath, 'utf8')) as string[]
  : ['/', '/ja', '/en', '/404.html']

export default defineNuxtConfig({
  modules: ['@nuxt/ui'],

  ssr: true,

  devtools: { enabled: false },

  app: {
    head: {
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#18181b' }
      ],
      link: [
        { rel: 'icon', type: 'image/png', href: '/favicon.png' }
      ]
    }
  },

  css: ['~/assets/css/main.css'],

  runtimeConfig: {
    public: {
      siteUrl: process.env.NUXT_PUBLIC_DOCS_SITE_URL || 'https://txun-docs.pages.dev',
      repoUrl: 'https://github.com/mtsgi/txun'
    }
  },

  alias: {
    '@docs-generated': path.join(siteDir, '.generated/docs-data'),
    '@docs-engine-runtime': path.resolve(siteDir, '../../packages/docs-engine/src/runtime')
  },

  compatibilityDate: '2025-01-15',

  nitro: {
    prerender: {
      crawlLinks: false,
      routes: prerenderRoutes
    }
  },

  fonts: {
    throwOnError: false,
    families: [
      { name: 'Inter', provider: 'google' },
      { name: 'Noto Sans JP', provider: 'google' }
    ]
  }
})
