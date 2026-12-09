<script setup lang="ts">
import type { DocsLocale, DocsSectionId } from '@docs-engine-runtime/types'
import { docsSitePath } from '@docs-engine-runtime/navigation'
import { isDocsLocale } from '../../composables/useDocsSite'
import DocsSearchPanel from '@docs-engine-runtime/components/DocsSearchPanel.vue'

defineOptions({ name: 'DeveloperDocsLanguageHome' })

definePageMeta({
  validate: route => isDocsLocale(route.params.locale)
})

const route = useRoute()
const router = useRouter()
const { catalog, sections: navSections } = useDocsSite()
const locale = computed(() => route.params.locale === 'en' ? 'en' : 'ja')
const mobileNavOpen = ref(false)
const { open: searchOpen, index: searchIndex, show: openSearchModal } = useDocsSiteSearch(() => locale.value)

const title = computed(() => locale.value === 'ja' ? 'TxunOS 開発者ドキュメント' : 'TxunOS Developer Docs')
const description = computed(() => locale.value === 'ja'
  ? 'TxunOS の独立 Nuxt Layer 開発ガイド、TypeScript/TSDoc 自動生成 API リファレンス、実践クックブック。'
  : 'Comprehensive developer guide, auto-generated TypeScript/TSDoc API reference, and practical cookbooks for TxunOS.')

useDocsSeo(() => ({ locale: locale.value, title: title.value, description: description.value }))

const SECTION_CARDS: Record<DocsLocale, Record<DocsSectionId, { title: string, description: string, icon: string, entry: string }>> = {
  ja: {
    guide: {
      title: 'ガイド',
      description: '環境構築、Nuxt Layers / npm Workspaces、アーキテクチャ、UI/UX、i18n、テスト・CI・Cloudflare Pages 公開を網羅。',
      icon: 'i-lucide-compass',
      entry: docsSitePath('ja', 'guide/getting-started')
    },
    api: {
      title: 'API リファレンス',
      description: 'TypeScript 型定義・TSDoc・Vue SFC から自動生成した Core Composables・Pinia ストア・公開型・Intent API 仕様。',
      icon: 'i-lucide-code-2',
      entry: docsSitePath('ja', 'api/overview')
    },
    cookbook: {
      title: 'クックブック',
      description: '最小アプリ作成、OPFS ファイル操作、Intent 送受信、設定永続化、共通 UI、コンテナクエリ対応の検証済みレシピ集。',
      icon: 'i-lucide-chef-hat',
      entry: docsSitePath('ja', 'cookbook/minimal-app')
    }
  },
  en: {
    guide: {
      title: 'Guide',
      description: 'Setup, Nuxt Layers / npm Workspaces, Core architecture, UI/UX, i18n, testing, CI, and Cloudflare Pages deployment.',
      icon: 'i-lucide-compass',
      entry: docsSitePath('en', 'guide/getting-started')
    },
    api: {
      title: 'API Reference',
      description: 'Auto-generated TypeScript/TSDoc/Vue SFC reference for Core composables, Pinia stores, public types, and Intent APIs.',
      icon: 'i-lucide-code-2',
      entry: docsSitePath('en', 'api/overview')
    },
    cookbook: {
      title: 'Cookbook',
      description: 'Compile-verified recipes for minimal apps, OPFS file operations, Intent routing, persistence, dialogs, and responsive UI.',
      icon: 'i-lucide-chef-hat',
      entry: docsSitePath('en', 'cookbook/minimal-app')
    }
  }
}

const sections = computed(() => navSections(locale.value))

async function onSelectSearch(payload: { pageId: string, anchor?: string }): Promise<void> {
  searchOpen.value = false
  await router.push(docsSitePath(locale.value, payload.pageId, payload.anchor))
}
</script>

<template>
  <div class="min-h-screen flex flex-col bg-default text-default">
    <DocsSiteHeader
      :locale="locale"
      :version="catalog.version"
      :commit="catalog.commit"
      @open-search="openSearchModal"
      @toggle-mobile-nav="mobileNavOpen = !mobileNavOpen"
    />

    <main class="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 space-y-14">
      <!-- ヒーロー -->
      <section class="space-y-6 text-center max-w-3xl mx-auto">
        <UBadge
          color="primary"
          variant="soft"
          size="md"
          class="font-mono"
        >
          TxunOS v{{ catalog.version }} · {{ catalog.commit.slice(0, 12) }}
        </UBadge>
        <h1 class="text-3xl sm:text-5xl font-extrabold tracking-tight text-highlighted">
          {{ title }}
        </h1>
        <p class="text-base sm:text-lg text-muted leading-relaxed">
          {{ description }}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
          <UButton
            :to="docsSitePath(locale, 'guide/getting-started')"
            size="lg"
            color="primary"
            icon="i-lucide-rocket"
            :label="locale === 'ja' ? 'はじめにを読む' : 'Get Started'"
          />
          <UButton
            :to="docsSitePath(locale, 'api/overview')"
            size="lg"
            color="neutral"
            variant="outline"
            icon="i-lucide-code-2"
            :label="locale === 'ja' ? 'API リファレンス' : 'API Reference'"
          />
          <UButton
            size="lg"
            color="neutral"
            variant="soft"
            icon="i-lucide-search"
            :label="locale === 'ja' ? '全文検索 (⌘K)' : 'Search (⌘K)'"
            @click="openSearchModal"
          />
        </div>
      </section>

      <!-- 3 部構成カード -->
      <section class="grid grid-cols-1 gap-5 md:grid-cols-3">
        <NuxtLink
          v-for="section in sections"
          :key="section.id"
          :to="SECTION_CARDS[locale][section.id].entry"
          class="group flex flex-col justify-between gap-4 rounded-xl border border-default bg-elevated/50 p-6 transition-all hover:border-primary hover:shadow-sm"
        >
          <div class="space-y-3">
            <div class="flex items-center gap-2.5">
              <span class="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
                <UIcon
                  :name="SECTION_CARDS[locale][section.id].icon"
                  class="size-5"
                />
              </span>
              <h2 class="text-lg font-bold text-highlighted group-hover:text-primary">
                {{ SECTION_CARDS[locale][section.id].title }}
              </h2>
            </div>
            <p class="text-sm leading-relaxed text-muted">
              {{ SECTION_CARDS[locale][section.id].description }}
            </p>
          </div>
          <div class="flex items-center justify-between text-xs font-medium text-primary">
            <span>{{ locale === 'ja' ? `${section.pages.length} ページ` : `${section.pages.length} pages` }}</span>
            <UIcon
              name="i-lucide-arrow-right"
              class="size-4 transition-transform group-hover:translate-x-0.5"
            />
          </div>
        </NuxtLink>
      </section>

      <!-- 全ページクイックインデックス -->
      <section class="grid grid-cols-1 gap-6 md:grid-cols-3 border-t border-default pt-10">
        <div
          v-for="section in sections"
          :key="section.id"
          class="space-y-3"
        >
          <h3 class="text-xs font-semibold uppercase tracking-wider text-muted">
            {{ SECTION_CARDS[locale][section.id].title }}
          </h3>
          <ul class="space-y-1.5">
            <li
              v-for="page in section.pages"
              :key="page.id"
            >
              <NuxtLink
                :to="docsSitePath(locale, page.id)"
                class="text-sm text-default hover:text-primary hover:underline"
              >
                {{ page.title }}
              </NuxtLink>
            </li>
          </ul>
        </div>
      </section>
    </main>

    <footer class="border-t border-default py-6 text-center text-xs text-muted">
      TxunOS Developer Docs · v{{ catalog.version }} ({{ catalog.commit }}) · MIT License
    </footer>

    <UModal
      v-model:open="mobileNavOpen"
      :title="locale === 'ja' ? 'ナビゲーション' : 'Navigation'"
      :ui="{ content: 'max-w-xs' }"
    >
      <template #body>
        <div class="space-y-4">
          <div
            v-for="section in sections"
            :key="section.id"
            class="space-y-1.5"
          >
            <p class="text-xs font-semibold uppercase tracking-wider text-muted">
              {{ SECTION_CARDS[locale][section.id].title }}
            </p>
            <ul class="space-y-1">
              <li
                v-for="page in section.pages"
                :key="page.id"
              >
                <NuxtLink
                  :to="docsSitePath(locale, page.id)"
                  class="block rounded-md px-2 py-1 text-sm text-default hover:bg-elevated"
                  @click="mobileNavOpen = false"
                >
                  {{ page.title }}
                </NuxtLink>
              </li>
            </ul>
          </div>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="searchOpen"
      :title="locale === 'ja' ? 'ドキュメント検索' : 'Search Documentation'"
      :ui="{ content: 'max-w-xl' }"
    >
      <template #body>
        <DocsSearchPanel
          :index="searchIndex"
          :locale="locale"
          autofocus
          @select="onSelectSearch"
          @close="searchOpen = false"
        />
      </template>
    </UModal>
  </div>
</template>
