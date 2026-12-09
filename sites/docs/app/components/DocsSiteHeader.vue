<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { DocsLocale } from '@docs-engine-runtime/types'
import { docsSitePath } from '@docs-engine-runtime/navigation'

const props = defineProps<{
  locale: DocsLocale
  currentPageId?: string
  version: string
  commit: string
  showTocButton?: boolean
}>()

const emit = defineEmits<{
  openSearch: []
  toggleMobileNav: []
  toggleMobileToc: []
}>()

const colorMode = useColorMode()
const runtimeConfig = useRuntimeConfig()
const route = useRoute()

const otherLocale = computed<DocsLocale>(() => (props.locale === 'ja' ? 'en' : 'ja'))
const currentHash = ref('')

function syncHash(): void {
  if (import.meta.client) {
    currentHash.value = window.location.hash || route.hash || ''
  }
}

watch(() => route.hash, syncHash)

onMounted(() => {
  syncHash()
  window.addEventListener('hashchange', syncHash)
})

onUnmounted(() => {
  window.removeEventListener('hashchange', syncHash)
})

const switchLocaleHref = computed(() => {
  const base = docsSitePath(otherLocale.value, props.currentPageId)
  return `${base}${currentHash.value}`
})

function toggleTheme(): void {
  colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
}

const navLinks = computed(() => [
  {
    to: docsSitePath(props.locale, 'guide/getting-started'),
    label: props.locale === 'ja' ? 'ガイド' : 'Guide'
  },
  {
    to: docsSitePath(props.locale, 'api/overview'),
    label: props.locale === 'ja' ? 'API リファレンス' : 'API Reference'
  },
  {
    to: docsSitePath(props.locale, 'cookbook/minimal-app'),
    label: props.locale === 'ja' ? 'クックブック' : 'Cookbook'
  }
])
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-default bg-default/90 backdrop-blur">
    <div class="mx-auto flex h-14 max-w-[90rem] items-center justify-between gap-3 px-4 sm:px-6">
      <div class="flex items-center gap-2 min-w-0">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-menu"
          class="lg:hidden justify-center"
          :aria-label="locale === 'ja' ? 'ナビゲーションを開く' : 'Open navigation'"
          @click="emit('toggleMobileNav')"
        />

        <NuxtLink
          :to="docsSitePath(locale)"
          class="flex items-center gap-2 text-highlighted hover:opacity-90 min-w-0"
        >
          <span class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-inverted">
            <UIcon
              name="i-lucide-book-open"
              class="size-4"
            />
          </span>
          <span class="truncate text-sm sm:text-base font-bold tracking-tight">
            TxunOS Docs
          </span>
        </NuxtLink>

        <UBadge
          color="neutral"
          variant="subtle"
          size="xs"
          class="hidden sm:inline-flex font-mono"
        >
          v{{ version }} · {{ commit.slice(0, 12) }}
        </UBadge>

        <nav
          class="ml-4 hidden md:flex items-center gap-1"
          :aria-label="locale === 'ja' ? '主要セクション' : 'Primary sections'"
        >
          <NuxtLink
            v-for="link in navLinks"
            :key="link.to"
            :to="link.to"
            class="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted transition-colors hover:bg-elevated hover:text-highlighted"
          >
            {{ link.label }}
          </NuxtLink>
        </nav>
      </div>

      <div class="flex items-center gap-1.5">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-search"
          :aria-label="locale === 'ja' ? 'ドキュメントを検索' : 'Search documentation'"
          @click="emit('openSearch')"
        >
          <span class="hidden sm:inline">{{ locale === 'ja' ? '検索...' : 'Search...' }}</span>
          <UKbd
            size="sm"
            class="hidden md:inline-flex"
          >
            ⌘K
          </UKbd>
        </UButton>

        <UButton
          :to="switchLocaleHref"
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-languages"
          :label="otherLocale === 'ja' ? '日本語' : 'EN'"
          :aria-label="locale === 'ja' ? '英語へ切り替え' : 'Switch to Japanese'"
        />

        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          :icon="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
          class="justify-center"
          :aria-label="locale === 'ja' ? 'テーマ切替' : 'Toggle theme'"
          @click="toggleTheme"
        />

        <UButton
          v-if="showTocButton"
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-list"
          class="xl:hidden justify-center"
          :aria-label="locale === 'ja' ? 'ページ内目次を開く' : 'Open table of contents'"
          @click="emit('toggleMobileToc')"
        />

        <UButton
          :to="runtimeConfig.public.repoUrl"
          target="_blank"
          rel="noopener noreferrer"
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-github"
          class="hidden sm:inline-flex justify-center"
          aria-label="GitHub"
        />
      </div>
    </div>
  </header>
</template>
