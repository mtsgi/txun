<script setup lang="ts">
import { docsPageId, findDocsPage, isDocsLocale, useDocsSeo } from '../../composables/useDocsSite'

defineOptions({ name: 'DeveloperDocsPage' })

definePageMeta({
  validate(route) {
    const locale = route.params.locale
    return isDocsLocale(locale) && Boolean(findDocsPage(locale, docsPageId(route.params.slug)))
  }
})

const route = useRoute()
const locale = computed(() => route.params.locale === 'en' ? 'en' : 'ja')
const page = computed(() => findDocsPage(locale.value, docsPageId(route.params.slug)))

useDocsSeo(() => ({
  title: `${page.value?.title ?? 'Developer Docs'} | TxunOS Developer Docs`,
  description: page.value?.description ?? '',
  locale: locale.value,
  pageId: page.value?.id
}))
</script>

<template>
  <DocsSiteShell
    v-if="page"
    :locale="locale"
    :page="page"
  />
</template>
