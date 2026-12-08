// docs:start layer
import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  $meta: { name: 'txun-notes-example' },
  components: [{ path: './components/apps', prefix: 'Apps', global: true }]
})
// docs:end
