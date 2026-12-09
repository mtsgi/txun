// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  {
    ignores: [
      'layers/developer-docs/public/developer-docs/**',
      'layers/developer-docs/app/generated/**',
      'sites/docs/.nuxt/**',
      'sites/docs/.output/**',
      'sites/docs/.generated/**',
      'sites/docs/public/docs-data/**'
    ]
  },
  {
    files: ['sites/docs/app/pages/**/*.vue', 'sites/docs/app/error.vue'],
    rules: {
      'vue/multi-word-component-names': 'off'
    }
  }
)
