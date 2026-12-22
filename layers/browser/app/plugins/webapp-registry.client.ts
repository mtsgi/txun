import { useBrowserStore } from '../stores/browser'

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('app:mounted', () => {
    const browserStore = useBrowserStore()
    void browserStore.initialize().catch(console.error)
  })
})
