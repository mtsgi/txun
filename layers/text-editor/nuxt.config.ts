export default defineNuxtConfig({
  $meta: {
    description: 'TxunOS Built-in App Layer - text-editor',
    name: 'txunos-text-editor',
    version: '1.0.0'
  },

  hooks: {
    'build:manifest'(manifest) {
      const keys = Object.keys(manifest)
      const roots = new Set(keys.filter(id => id.endsWith('/components/editor/EditorWorkspace.vue')))

      function reachable(entries: string[], skip = new Set<string>()): Set<string> {
        const seen = new Set<string>()
        const queue = entries.slice()
        while (queue.length) {
          const id = queue.pop()!
          const asset = manifest[id]
          if (!asset || seen.has(id) || skip.has(id)) continue
          seen.add(id)
          queue.push(...asset.imports ?? [], ...asset.dynamicImports ?? [], ...asset.css ?? [], ...asset.assets ?? [])
        }
        return seen
      }

      // Nuxt otherwise emits idle prefetch hints for dynamic imports on the OS shell.
      const shared = reachable(keys.filter(id => manifest[id]?.isEntry), roots)
      for (const id of reachable([...roots])) {
        if (!shared.has(id) && manifest[id]) manifest[id].prefetch = false
      }
    }
  },

  i18n: {
    locales: [
      { code: 'ja', file: 'ja.json', name: '日本語' },
      { code: 'en', file: 'en.json', name: 'English' }
    ]
  }
})
