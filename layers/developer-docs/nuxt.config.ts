export default defineNuxtConfig({
  $meta: {
    description: 'TxunOS Built-in App Layer - developer-docs',
    name: 'txunos-developer-docs',
    version: '1.0.0'
  },

  components: [
    {
      path: './components/apps',
      global: true,
      prefix: 'Apps'
    }
  ],

  i18n: {
    locales: [
      { code: 'ja', file: 'ja.json', name: '日本語' },
      { code: 'en', file: 'en.json', name: 'English' }
    ]
  },

  icon: {
    clientBundle: {
      icons: [
        'lucide:alert-triangle',
        'lucide:arrow-left',
        'lucide:arrow-right',
        'lucide:book-open',
        'lucide:check',
        'lucide:check-circle-2',
        'lucide:chef-hat',
        'lucide:clipboard-check',
        'lucide:cloud-off',
        'lucide:code-2',
        'lucide:compass',
        'lucide:copy',
        'lucide:external-link',
        'lucide:file-question',
        'lucide:globe',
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
