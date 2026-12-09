<script setup lang="ts">
import type { NuxtError } from '#app'

defineOptions({ name: 'DeveloperDocsError' })

const props = defineProps<{
  error: NuxtError
}>()

const colorMode = useColorMode()
</script>

<template>
  <UApp :class="colorMode.value === 'dark' ? 'dark' : ''">
    <main class="flex min-h-screen flex-col items-center justify-center gap-5 px-6 text-center">
      <UBadge
        color="primary"
        variant="subtle"
        size="lg"
      >
        {{ props.error.statusCode ?? 404 }}
      </UBadge>
      <h1 class="text-2xl font-bold text-highlighted">
        Page Not Found / ページが見つかりません
      </h1>
      <p class="max-w-md text-sm text-muted">
        {{ props.error.statusMessage || 'The requested documentation page does not exist.' }}
      </p>
      <div class="flex flex-wrap justify-center gap-3">
        <UButton
          to="/ja/"
          color="primary"
          icon="i-lucide-book-open"
          label="日本語ドキュメント"
        />
        <UButton
          to="/en/"
          color="neutral"
          variant="outline"
          icon="i-lucide-globe"
          label="English Docs"
        />
      </div>
    </main>
  </UApp>
</template>
