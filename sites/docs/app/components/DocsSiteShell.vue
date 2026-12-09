<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type {
  DocsApiGroup,
  DocsHeading,
  DocsLocale,
  DocsPage,
  DocsSearchIndex
} from '@docs-engine-runtime/types'
import { buildDocsSitePath } from '@docs-engine-runtime/url'
import DocsNavTree from '@docs-engine-runtime/components/DocsNavTree.vue'
import DocsToc from '@docs-engine-runtime/components/DocsToc.vue'
import DocsArticleView from '@docs-engine-runtime/components/DocsArticleView.vue'
import DocsSearchPanel from '@docs-engine-runtime/components/DocsSearchPanel.vue'

const props = defineProps<{
  locale: DocsLocale
  page: DocsPage
}>()

const { catalog, apiBundle, getSiblings, loadSearchIndex } = useDocsSite()
const router = useRouter()
const route = useRoute()
const toast = useToast()

const searchOpen = ref(false)
const mobileNavOpen = ref(false)
const mobileTocOpen = ref(false)
const searchIndex = ref<DocsSearchIndex | null>(null)
const activeAnchor = ref('')
const missingAnchor = ref('')

const sections = computed(() => catalog.sections[props.locale])
const siblings = computed(() => getSiblings(props.locale, props.page.id))
const apiGroup = computed<DocsApiGroup | null>(() => {
  const groupId = props.page.apiGroup
  if (!groupId) return null
  return apiBundle.groups[groupId] ?? null
})

const combinedHeadings = computed<DocsHeading[]>(() => {
  const base = props.page.headings
  const group = apiGroup.value
  if (!group || group.symbols.length === 0) return base
  return [
    ...base,
    {
      id: 'api-symbols',
      text: props.locale === 'ja' ? '公開 API シンボル一覧' : 'Public API Symbols',
      level: 2
    },
    ...group.symbols.map(sym => ({
      id: sym.anchor,
      text: sym.name,
      level: 3 as const
    }))
  ]
})

function resolveHref(pageId: string, anchor?: string): string {
  return buildDocsSitePath(props.locale, pageId, anchor)
}

async function scrollToAnchor(anchor: string): Promise<void> {
  if (!import.meta.client) return
  await nextTick()
  if (!anchor) {
    missingAnchor.value = ''
    activeAnchor.value = ''
    return
  }
  const el = document.getElementById(anchor)
  if (!el) {
    missingAnchor.value = anchor
    activeAnchor.value = ''
    return
  }
  missingAnchor.value = ''
  activeAnchor.value = anchor
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  el.classList.remove('docs-anchor-flash')
  void el.offsetWidth
  el.classList.add('docs-anchor-flash')
}

async function navigateToPage(payload: { pageId: string, anchor?: string }): Promise<void> {
  mobileNavOpen.value = false
  mobileTocOpen.value = false
  searchOpen.value = false

  const targetPath = buildDocsSitePath(props.locale, payload.pageId, payload.anchor)
  if (payload.pageId === props.page.id) {
    if (import.meta.client && payload.anchor) {
      window.history.replaceState(null, '', targetPath)
    }
    await scrollToAnchor(payload.anchor ?? '')
    return
  }
  await router.push(targetPath)
}

async function openSearchModal(): Promise<void> {
  searchOpen.value = true
  if (!searchIndex.value || searchIndex.value.locale !== props.locale) {
    searchIndex.value = await loadSearchIndex(props.locale)
  }
}

async function handleCopyCode(code: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(code)
  }
  toast.add({
    title: props.locale === 'ja' ? 'コードをコピーしました' : 'Copied code to clipboard',
    color: 'success',
    icon: 'i-lucide-clipboard-check'
  })
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    void openSearchModal()
  }
}

watch(() => props.locale, async (nextLocale) => {
  if (searchOpen.value || searchIndex.value) {
    searchIndex.value = await loadSearchIndex(nextLocale)
  }
})

watch(() => [props.page.id, route.hash], async () => {
  const hash = route.hash ? decodeURIComponent(route.hash.slice(1)) : ''
  await scrollToAnchor(hash)
})

onMounted(async () => {
  window.addEventListener('keydown', handleGlobalKeydown)
  const hash = window.location.hash ? decodeURIComponent(window.location.hash.slice(1)) : ''
  if (hash) await scrollToAnchor(hash)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div class="min-h-screen flex flex-col bg-default text-default">
    <DocsSiteHeader
      :locale="locale"
      :current-page-id="page.id"
      :version="catalog.version"
      :commit="catalog.commit"
      show-toc-button
      @open-search="openSearchModal"
      @toggle-mobile-nav="mobileNavOpen = !mobileNavOpen"
      @toggle-mobile-toc="mobileTocOpen = !mobileTocOpen"
    />

    <div class="mx-auto flex w-full max-w-[90rem] flex-1">
      <!-- 左ナビゲーション（デスクトップ固定） -->
      <aside class="hidden lg:block w-64 shrink-0 border-r border-default px-4 py-6">
        <div class="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-1">
          <DocsNavTree
            :sections="sections"
            :active-page-id="page.id"
            :locale="locale"
            :resolve-href="resolveHref"
            @navigate="navigateToPage"
          />
        </div>
      </aside>

      <!-- 中央本文 -->
      <main class="min-w-0 flex-1 px-5 py-8 sm:px-8 lg:px-10">
        <div class="mx-auto max-w-3xl">
          <DocsArticleView
            :page="page"
            :locale="locale"
            :api-group="apiGroup"
            :prev-page="siblings.prev"
            :next-page="siblings.next"
            :version="catalog.version"
            :commit="catalog.commit"
            :missing-anchor="missingAnchor"
            :resolve-href="resolveHref"
            :on-copy-code="handleCopyCode"
            @navigate="navigateToPage"
          />
        </div>
      </main>

      <!-- 右ページ内目次（ワイド幅固定） -->
      <aside class="hidden xl:block w-60 shrink-0 border-l border-default px-4 py-6">
        <div class="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
          <DocsToc
            :headings="combinedHeadings"
            :active-anchor="activeAnchor"
            :locale="locale"
            @select="anchor => navigateToPage({ pageId: page.id, anchor })"
          />
        </div>
      </aside>
    </div>

    <!-- モバイル左ナビゲーションモーダル -->
    <UModal
      v-model:open="mobileNavOpen"
      :title="locale === 'ja' ? 'ナビゲーション' : 'Navigation'"
      :ui="{ content: 'max-w-xs' }"
    >
      <template #body>
        <DocsNavTree
          :sections="sections"
          :active-page-id="page.id"
          :locale="locale"
          :resolve-href="resolveHref"
          @navigate="navigateToPage"
        />
      </template>
    </UModal>

    <!-- モバイル・タブレット右目次モーダル -->
    <UModal
      v-model:open="mobileTocOpen"
      :title="locale === 'ja' ? 'このページの内容' : 'On this page'"
      :ui="{ content: 'max-w-xs' }"
    >
      <template #body>
        <DocsToc
          :headings="combinedHeadings"
          :active-anchor="activeAnchor"
          :locale="locale"
          @select="anchor => navigateToPage({ pageId: page.id, anchor })"
        />
      </template>
    </UModal>

    <!-- 全文検索モーダル -->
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
          @select="navigateToPage"
          @close="searchOpen = false"
        />
      </template>
    </UModal>
  </div>
</template>
