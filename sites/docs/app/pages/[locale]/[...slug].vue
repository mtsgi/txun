<script setup lang="ts">
import DocsReader from '#docs-engine/DocsReader.vue'
import type { DocsBundle, DocsLocale, DocsLocation } from '#docs-engine/types'
import source from '#docs-bundle'

defineOptions({ name: 'DeveloperDocsPage' })

const bundle = source as DocsBundle

definePageMeta({
  validate(route) {
    const locale = route.params.locale
    if (locale !== 'en' && locale !== 'ja') return false
    const slug = route.params.slug
    const id = (Array.isArray(slug) ? slug.join('/') : slug)?.replace(/^\/+|\/+$/g, '') || 'index'
    return (source as DocsBundle).editions[locale].pages.some(page => page.id === id)
  }
})

const route = useRoute()
const mode = useColorMode()
const { public: runtime } = useRuntimeConfig()
const locale = computed<DocsLocale>(() => route.params.locale === 'en' ? 'en' : 'ja')
const alternate = computed<DocsLocale>(() => locale.value === 'en' ? 'ja' : 'en')
const location = computed<DocsLocation>(() => {
  const slug = route.params.slug
  const pageId = (Array.isArray(slug) ? slug.join('/') : slug)?.replace(/^\/+|\/+$/g, '') || 'index'
  return { pageId, anchor: route.hash.slice(1) || undefined }
})
const current = computed(() => bundle.editions[locale.value].pages.find(page => page.id === location.value.pageId))

function href({ pageId, anchor }: DocsLocation, language = locale.value): string {
  const path = pageId === 'index' ? '' : pageId + '/'
  return `/${language}/${path}${anchor ? '#' + anchor : ''}`
}

function canonical(language: DocsLocale): string {
  return new URL(href({ pageId: location.value.pageId }, language), runtime.docsSiteUrl).href
}

function navigate(next: DocsLocation): void {
  void navigateTo(href(next))
}

useSeoMeta({
  title: () => `${current.value?.title ?? 'Developer Docs'} · TxunOS`,
  description: () => current.value?.description
})
useHead(() => ({
  htmlAttrs: { lang: locale.value },
  link: [
    { rel: 'canonical', href: canonical(locale.value) },
    { rel: 'alternate', hreflang: 'ja', href: canonical('ja') },
    { rel: 'alternate', hreflang: 'en', href: canonical('en') },
    { rel: 'alternate', hreflang: 'x-default', href: canonical('ja') }
  ]
}))
</script>

<template>
  <main class="docs-site-shell">
    <DocsReader
      :bundle="bundle"
      :locale="locale"
      :location="location"
      :href="href"
      @navigate="navigate"
    >
      <template #controls>
        <UButton
          :to="href(location, alternate)"
          :lang="alternate"
          size="sm"
          color="neutral"
          variant="ghost"
        >
          {{ alternate === 'ja' ? '日本語' : 'English' }}
        </UButton>
        <ClientOnly>
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            @click="mode.preference = mode.value === 'dark' ? 'light' : 'dark'"
          >
            {{ mode.value === 'dark' ? (locale === 'ja' ? 'ライト' : 'Light') : (locale === 'ja' ? 'ダーク' : 'Dark') }}
          </UButton>
        </ClientOnly>
      </template>
    </DocsReader>
  </main>
</template>

<style scoped>
.docs-site-shell {
  container-type: inline-size;
  height: 100dvh;
}
</style>
