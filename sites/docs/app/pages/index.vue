<script setup lang="ts">
defineOptions({ name: 'DeveloperDocsHome' })

useHead({
  htmlAttrs: { lang: 'ja' },
  title: 'TxunOS Developer Docs'
})
</script>

<template>
  <main class="grid min-h-dvh place-content-center gap-4 p-6">
    <h1 class="text-3xl font-bold">
      TxunOS Developer Docs
    </h1>
    <div class="flex gap-2">
      <UButton
        to="/ja/"
        lang="ja"
      >
        日本語
      </UButton>
      <UButton
        to="/en/"
        lang="en"
        color="neutral"
        variant="outline"
      >
        English
      </UButton>
    </div>
  </main>
</template>
