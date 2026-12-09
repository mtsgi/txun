<script setup lang="ts">
import type { DocsLocale } from '@docs-engine-runtime/types'

const route = useRoute()
const { isValidLocale, getPage } = useDocsSite()
const runtimeConfig = useRuntimeConfig()

const rawLocale = String(route.params.locale ?? '')
if (!isValidLocale(rawLocale)) {
  throw createError({ statusCode: 404, statusMessage: 'Unsupported locale' })
}
const locale: DocsLocale = rawLocale

const slugParam = route.params.slug
const pageId = (Array.isArray(slugParam) ? slugParam.join('/') : String(slugParam ?? '')).replace(/^\/+|\/+$/g, '')
const page = getPage(locale, pageId)
if (!page) {
  throw createError({ statusCode: 404, statusMessage: `Documentation page not found: ${pageId}` })
}

const siteUrl = runtimeConfig.public.siteUrl.replace(/\/+$/, '')
const fullTitle = `${page.title} | TxunOS Developer Docs`
const canonicalUrl = `${siteUrl}/${locale}/${page.id}`

useHead({
  htmlAttrs: { lang: locale },
  link: [
    { rel: 'canonical', href: canonicalUrl },
    { rel: 'alternate', hreflang: 'ja', href: `${siteUrl}/ja/${page.id}` },
    { rel: 'alternate', hreflang: 'en', href: `${siteUrl}/en/${page.id}` },
    { rel: 'alternate', hreflang: 'x-default', href: `${siteUrl}/en/${page.id}` }
  ]
})

useSeoMeta({
  title: fullTitle,
  description: page.description,
  ogTitle: fullTitle,
  ogDescription: page.description,
  ogType: 'article',
  ogUrl: canonicalUrl,
  ogLocale: locale === 'ja' ? 'ja_JP' : 'en_US',
  twitterCard: 'summary'
})
</script>

<template>
  <DocsSiteShell
    :locale="locale"
    :page="page"
  />
</template>
