<script setup lang="ts">
import type { DocsLocale, DocsLocation, DocsPage } from '@docs-engine-runtime/types'
import { docsHeadings, docsSitePath, resolveDocsLocation } from '@docs-engine-runtime/navigation'
import DocsNavTree from '@docs-engine-runtime/components/DocsNavTree.vue'
import DocsToc from '@docs-engine-runtime/components/DocsToc.vue'
import DocsArticleView from '@docs-engine-runtime/components/DocsArticleView.vue'
import DocsSearchPanel from '@docs-engine-runtime/components/DocsSearchPanel.vue'

const props = defineProps<{
  locale: DocsLocale
  page: DocsPage
}>()

const { bundle, catalog, sections: navSections, getSiblings } = useDocsSite()
const { open: searchOpen, index: searchIndex, show: openSearchModal } = useDocsSiteSearch(() => props.locale)
const router = useRouter()
const route = useRoute()
const toast = useToast()

const mobileNavOpen = ref(false)
const mobileTocOpen = ref(false)
const activeAnchor = ref('')
const missingAnchor = ref('')

const sections = computed(() => navSections(props.locale))
const siblings = computed(() => getSiblings(props.locale, props.page.id))
const apiGroup = computed(() => props.page.apiGroup ? bundle.api?.[props.page.apiGroup] : undefined)
const combinedHeadings = computed(() => docsHeadings(bundle, props.page, props.locale))

function resolveHref(pageId: string, anchor?: string): string {
  return docsSitePath(props.locale, pageId, anchor)
}

async function scrollToAnchor(rawAnchor: string): Promise<void> {
  if (!import.meta.client) return
  const requested = resolveDocsLocation(bundle, { pageId: props.page.id, anchor: rawAnchor }).anchor ?? ''
  await nextTick()
  const target = requested ? document.getElementById(requested) : null
  missingAnchor.value = requested && !target ? rawAnchor : ''
  activeAnchor.value = target ? requested : ''
  if (!target) {
    window.scrollTo(0, 0)
    return
  }
  target.scrollIntoView({ block: 'start' })
  target.tabIndex = -1
  target.focus({ preventScroll: true })
}

async function navigateToPage(location: DocsLocation): Promise<void> {
  mobileNavOpen.value = false
  mobileTocOpen.value = false
  searchOpen.value = false
  const path = resolveHref(location.pageId, location.anchor)
  if (path === route.fullPath) await scrollToAnchor(location.anchor ?? '')
  else await router.push(path)
}

async function handleCopyCode(code: string): Promise<void> {
  await navigator.clipboard.writeText(code)
  toast.add({
    title: props.locale === 'ja' ? 'コードをコピーしました' : 'Copied code to clipboard',
    color: 'success',
    icon: 'i-lucide-clipboard-check'
  })
}

watch(() => [props.locale, props.page.id, route.hash], () => scrollToAnchor(route.hash.slice(1)), { flush: 'post' })
onMounted(() => {
  if (route.hash) void scrollToAnchor(route.hash.slice(1))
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
