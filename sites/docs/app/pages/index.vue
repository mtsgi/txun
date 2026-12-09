<script setup lang="ts">
const { catalog } = useDocsSite()
const runtimeConfig = useRuntimeConfig()
const siteUrl = runtimeConfig.public.siteUrl.replace(/\/+$/, '')

useHead({
  htmlAttrs: { lang: 'ja' },
  link: [
    { rel: 'canonical', href: `${siteUrl}/ja` },
    { rel: 'alternate', hreflang: 'ja', href: `${siteUrl}/ja` },
    { rel: 'alternate', hreflang: 'en', href: `${siteUrl}/en` },
    { rel: 'alternate', hreflang: 'x-default', href: `${siteUrl}/en` }
  ]
})

useSeoMeta({
  title: 'TxunOS Developer Docs',
  description: 'Official developer documentation for TxunOS — Nuxt 4 Layers, Core API Reference, and Cookbooks in Japanese and English.',
  ogTitle: 'TxunOS Developer Docs',
  ogDescription: 'Official developer documentation for TxunOS — Nuxt 4 Layers, Core API Reference, and Cookbooks.'
})
</script>

<template>
  <main class="flex min-h-screen flex-col items-center justify-center bg-default px-6 py-16 text-center">
    <div class="max-w-xl space-y-6">
      <div class="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary text-inverted shadow-md">
        <UIcon
          name="i-lucide-book-open"
          class="size-7"
        />
      </div>

      <div class="space-y-2">
        <h1 class="text-3xl sm:text-4xl font-bold tracking-tight text-highlighted">
          TxunOS Developer Docs
        </h1>
        <p class="text-sm sm:text-base text-muted leading-relaxed">
          TxunOS の独立 Nuxt Layer 開発ガイド・自動生成 API リファレンス・クックブック（日本語 / English）
        </p>
      </div>

      <div class="flex flex-wrap items-center justify-center gap-3">
        <UButton
          to="/ja"
          size="lg"
          color="primary"
          icon="i-lucide-book-open"
          label="日本語ドキュメントを見る"
        />
        <UButton
          to="/en"
          size="lg"
          color="neutral"
          variant="outline"
          icon="i-lucide-globe"
          label="Read English Docs"
        />
      </div>

      <p class="font-mono text-xs text-muted">
        TxunOS v{{ catalog.version }} · {{ catalog.commit }}
      </p>
    </div>
  </main>
</template>
