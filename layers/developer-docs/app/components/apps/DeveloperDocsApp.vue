<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import '../../generated/engine/styles.css'
import { DocsOfflineSyncManager, parseDocsUrl } from '../../generated/engine/index'
import type {
  DocsApiBundle,
  DocsApiGroup,
  DocsCatalog,
  DocsHeading,
  DocsLocale,
  DocsPage,
  DocsPageSummary,
  DocsSearchIndex,
  DocsSyncProgress
} from '../../generated/engine/types'
import DocsNavTree from '../../generated/engine/components/DocsNavTree.vue'
import DocsToc from '../../generated/engine/components/DocsToc.vue'
import DocsArticleView from '../../generated/engine/components/DocsArticleView.vue'
import DocsSearchPanel from '../../generated/engine/components/DocsSearchPanel.vue'

const DEFAULT_PAGE_ID = 'guide/getting-started'

const props = defineProps<{
  windowId: string
  syncManager?: DocsOfflineSyncManager
}>()

const { t, locale } = useI18n()
const { notify } = useDesktopNotification()
const { copyText } = useClipboard()
const runtimeConfig = useRuntimeConfig()

const manager = props.syncManager ?? new DocsOfflineSyncManager({
  baseURL: runtimeConfig.app.baseURL || '/'
})

const docsLocale = computed<DocsLocale>(() => (locale.value === 'en' ? 'en' : 'ja'))

const syncState = ref<DocsSyncProgress>({
  phase: 'idle',
  completedAssets: 0,
  totalAssets: 0,
  bytesLoaded: 0,
  bytesTotal: 0,
  offlineReady: false,
  isOffline: false
})

const catalog = ref<DocsCatalog | null>(null)
const apiBundle = ref<DocsApiBundle | null>(null)
const searchIndex = ref<DocsSearchIndex | null>(null)
const currentPageId = ref(DEFAULT_PAGE_ID)
const currentPage = ref<DocsPage | null>(null)
const notFoundPageId = ref<string | null>(null)
const activeAnchor = ref('')
const missingAnchor = ref('')

const desktopNavVisible = ref(true)
const mobileNavOpen = ref(false)
const tocDrawerOpen = ref(false)
const searchModalOpen = ref(false)
const updateErrorBanner = ref<string | null>(null)
const mainScrollRef = ref<HTMLElement | null>(null)

let pendingTarget: { pageId: string, anchor: string } | null = null

const isInitialLoading = computed(() =>
  !catalog.value && (
    syncState.value.phase === 'idle'
    || syncState.value.phase === 'checking'
    || syncState.value.phase === 'downloading'
    || syncState.value.phase === 'verifying-runtime'
  )
)

const isInitialError = computed(() =>
  !catalog.value && syncState.value.phase === 'error'
)

const progressPercent = computed(() => {
  if (syncState.value.totalAssets <= 0) return 0
  return Math.min(100, Math.round((syncState.value.completedAssets / syncState.value.totalAssets) * 100))
})

const navSections = computed(() => catalog.value?.sections[docsLocale.value] ?? [])

const flatPages = computed<DocsPageSummary[]>(() =>
  navSections.value.flatMap(section => section.pages)
)

const siblingPages = computed(() => {
  const list = flatPages.value
  const index = list.findIndex(item => item.id === currentPageId.value)
  if (index === -1) return { prev: null, next: null }
  return {
    prev: list[index - 1] ?? null,
    next: list[index + 1] ?? null
  }
})

const currentApiGroup = computed<DocsApiGroup | null>(() => {
  const groupId = currentPage.value?.apiGroup
  if (!groupId || !apiBundle.value) return null
  return apiBundle.value.groups[groupId] ?? null
})

const combinedHeadings = computed<DocsHeading[]>(() => {
  const base = currentPage.value?.headings ?? []
  const group = currentApiGroup.value
  if (!group || group.symbols.length === 0) return base
  return [
    ...base,
    {
      id: 'api-symbols',
      text: docsLocale.value === 'ja' ? '公開 API シンボル一覧' : 'Public API Symbols',
      level: 2
    },
    ...group.symbols.map(sym => ({
      id: sym.anchor,
      text: sym.name,
      level: 3 as const
    }))
  ]
})

const statusBadge = computed<{
  label: string
  color: 'success' | 'info' | 'warning' | 'error' | 'neutral'
  icon: string
}>(() => {
  const s = syncState.value
  if (s.phase === 'updating' || s.phase === 'downloading' || s.phase === 'checking' || s.phase === 'verifying-runtime') {
    return {
      label: t('apps.developerDocs.statusUpdating'),
      color: 'info',
      icon: 'i-lucide-loader-circle'
    }
  }
  if (s.phase === 'error' && !catalog.value) {
    return {
      label: t('apps.developerDocs.statusError'),
      color: 'error',
      icon: 'i-lucide-wifi-off'
    }
  }
  if (s.isOffline && catalog.value) {
    return {
      label: t('apps.developerDocs.statusViewingOffline'),
      color: 'warning',
      icon: 'i-lucide-cloud-off'
    }
  }
  if (s.offlineReady) {
    return {
      label: t('apps.developerDocs.statusOfflineReady'),
      color: 'success',
      icon: 'i-lucide-check-circle-2'
    }
  }
  return {
    label: t('apps.developerDocs.statusOnlineOnly'),
    color: 'neutral',
    icon: 'i-lucide-globe'
  }
})

const statusDetailText = computed(() => {
  const s = syncState.value
  if (s.offlineReady) return t('apps.developerDocs.offlineReadyDetail')
  switch (s.offlineUnavailableReason) {
    case 'no-service-worker': return t('apps.developerDocs.onlineOnlyNoSw')
    case 'cache-api-unavailable': return t('apps.developerDocs.onlineOnlyNoCache')
    case 'runtime-assets-unverified': return t('apps.developerDocs.onlineOnlyUnverified')
    default: return t('apps.developerDocs.onlineOnlyNoSw')
  }
})

const syncPhaseMessage = computed(() => {
  const s = syncState.value
  switch (s.phase) {
    case 'downloading':
      return t('apps.developerDocs.syncDownloading', { completed: s.completedAssets, total: s.totalAssets })
    case 'verifying-runtime':
      return t('apps.developerDocs.syncVerifyingRuntime')
    case 'updating':
      return t('apps.developerDocs.syncUpdating', { completed: s.completedAssets, total: s.totalAssets })
    default:
      return t('apps.developerDocs.syncChecking')
  }
})

async function scrollToAnchor(anchor: string): Promise<void> {
  await nextTick()
  const container = mainScrollRef.value
  if (!container) return

  if (!anchor) {
    missingAnchor.value = ''
    activeAnchor.value = ''
    container.scrollTop = 0
    return
  }

  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(anchor)
    : anchor.replace(/["\\]/g, '\\$&')
  const target = container.querySelector<HTMLElement>(`[id="${escaped}"]`)
  if (!target) {
    missingAnchor.value = anchor
    activeAnchor.value = ''
    container.scrollTop = 0
    return
  }

  missingAnchor.value = ''
  activeAnchor.value = anchor
  if (typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  target.classList.remove('docs-anchor-flash')
  void target.offsetWidth
  target.classList.add('docs-anchor-flash')
}

async function openPage(pageId: string, anchor = ''): Promise<void> {
  const normalizedId = pageId.replace(/^\/+|\/+$/g, '') || DEFAULT_PAGE_ID
  mobileNavOpen.value = false
  tocDrawerOpen.value = false
  searchModalOpen.value = false

  if (!catalog.value) {
    pendingTarget = { pageId: normalizedId, anchor }
    return
  }

  const loaded = await manager.loadPage(docsLocale.value, normalizedId)
  currentPageId.value = normalizedId
  if (!loaded) {
    currentPage.value = null
    notFoundPageId.value = normalizedId
    missingAnchor.value = ''
    activeAnchor.value = ''
    return
  }

  notFoundPageId.value = null
  currentPage.value = loaded
  await scrollToAnchor(anchor)
}

async function loadBundleIntoState(): Promise<void> {
  const [loadedCatalog, loadedApi, loadedSearch] = await Promise.all([
    manager.loadCatalog(),
    manager.loadApiBundle(),
    manager.loadSearchIndex(docsLocale.value)
  ])
  catalog.value = loadedCatalog
  apiBundle.value = loadedApi
  searchIndex.value = loadedSearch

  const target = pendingTarget ?? { pageId: currentPageId.value, anchor: activeAnchor.value }
  pendingTarget = null
  await openPage(target.pageId, target.anchor)
}

async function runSync(): Promise<void> {
  updateErrorBanner.value = null
  const hadExisting = Boolean(catalog.value)
  const finalProgress = await manager.sync((progress) => {
    syncState.value = progress
  })
  syncState.value = finalProgress

  if (finalProgress.phase === 'error') {
    if (hadExisting || finalProgress.activeVersion) {
      updateErrorBanner.value = t('apps.developerDocs.updateFailedKeepExisting')
      if (!catalog.value && finalProgress.activeVersion) {
        await loadBundleIntoState()
      }
    }
    return
  }

  await loadBundleIntoState()
}

async function handleCopyCode(code: string): Promise<void> {
  await copyText(code)
  notify(t('apps.developerDocs.copiedToast'), { type: 'success', icon: 'i-lucide-clipboard-check' })
}

function handleExternalLink(url: string): void {
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(url)) {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

function handleKeydown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (catalog.value) searchModalOpen.value = true
  }
}

watch(docsLocale, async (nextLocale) => {
  if (!catalog.value) return
  try {
    searchIndex.value = await manager.loadSearchIndex(nextLocale)
    await openPage(currentPageId.value, activeAnchor.value)
  } catch {
    // keep current content if reload fails
  }
})

useAppIntent(props.windowId, async ({ items }, signal) => {
  for (const item of items) {
    if (signal.aborted) return
    if (item.kind !== 'url') continue
    const parsed = parseDocsUrl(item.url)
    if (!parsed) {
      notify(t('apps.developerDocs.invalidUrl'), { type: 'warning', icon: 'i-lucide-triangle-alert' })
      continue
    }
    await openPage(parsed.pageId || DEFAULT_PAGE_ID, parsed.anchor)
  }
})

onMounted(() => {
  void runSync()
})

onUnmounted(() => {
  manager.abort()
})
</script>

<template>
  <div
    class="developer-docs-app"
    tabindex="-1"
    @keydown="handleKeydown"
  >
    <!-- トップツールバー -->
    <header class="docs-toolbar">
      <div class="docs-toolbar-left">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-panel-left"
          class="docs-desktop-nav-btn justify-center"
          :aria-label="t('apps.developerDocs.toggleNav')"
          @click="desktopNavVisible = !desktopNavVisible"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-panel-left"
          class="docs-mobile-nav-btn justify-center"
          :aria-label="t('apps.developerDocs.toggleNav')"
          @click="mobileNavOpen = !mobileNavOpen"
        />
        <div class="flex items-center gap-1.5 min-w-0">
          <UIcon
            name="i-lucide-book-open"
            class="size-4 shrink-0 text-primary"
          />
          <span class="truncate text-sm font-semibold text-highlighted">
            {{ t('apps.developerDocs.name') }}
          </span>
        </div>
      </div>

      <div class="docs-toolbar-right">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-search"
          :disabled="!catalog"
          :aria-label="t('apps.developerDocs.searchTitle')"
          class="docs-search-btn"
          @click="searchModalOpen = true"
        >
          <span class="docs-toolbar-label">{{ t('apps.developerDocs.searchButton') }}</span>
          <UKbd
            size="sm"
            class="docs-toolbar-kbd"
          >
            ⌘K
          </UKbd>
        </UButton>

        <UPopover
          :content="{ align: 'end' }"
          :ui="{ content: 'z-[10012]' }"
        >
          <UButton
            :color="statusBadge.color"
            variant="soft"
            size="sm"
            :icon="statusBadge.icon"
            :aria-label="statusBadge.label"
            class="docs-status-btn"
          >
            <span class="docs-toolbar-label">{{ statusBadge.label }}</span>
          </UButton>
          <template #content>
            <div class="w-72 space-y-3 p-3.5 text-xs">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-highlighted">{{ statusBadge.label }}</span>
                <UBadge
                  v-if="syncState.activeVersion"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                  class="font-mono"
                >
                  v{{ syncState.activeVersion.version }}
                </UBadge>
              </div>
              <p class="leading-relaxed text-muted">
                {{ statusDetailText }}
              </p>
              <dl
                v-if="syncState.activeVersion"
                class="space-y-1 border-t border-default pt-2 font-mono text-[11px] text-muted"
              >
                <div class="flex justify-between gap-2">
                  <dt>{{ t('apps.developerDocs.commitLabel') }}</dt>
                  <dd class="text-highlighted">
                    {{ syncState.activeVersion.commit }}
                  </dd>
                </div>
                <div class="flex justify-between gap-2">
                  <dt>{{ t('apps.developerDocs.hashLabel') }}</dt>
                  <dd class="text-highlighted">
                    {{ syncState.activeVersion.contentHash }}
                  </dd>
                </div>
              </dl>
              <UButton
                block
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-refresh-cw"
                :label="t('apps.developerDocs.checkUpdates')"
                @click="runSync"
              />
            </div>
          </template>
        </UPopover>

        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-list"
          class="docs-toc-toggle-btn justify-center"
          :disabled="!currentPage"
          :aria-label="t('apps.developerDocs.toggleToc')"
          @click="tocDrawerOpen = !tocDrawerOpen"
        />
      </div>
    </header>

    <!-- 更新中 / 更新失敗バナー（既存コミット版を保持したまま表示） -->
    <div
      v-if="catalog && syncState.phase === 'updating'"
      class="border-b border-default bg-elevated px-4 py-2 text-xs text-muted space-y-1.5"
    >
      <div class="flex items-center justify-between">
        <span>{{ syncPhaseMessage }}</span>
        <span class="font-mono">{{ progressPercent }}%</span>
      </div>
      <UProgress
        :model-value="progressPercent"
        size="xs"
      />
    </div>
    <div
      v-else-if="updateErrorBanner"
      class="border-b border-default px-4 py-2"
    >
      <UAlert
        color="warning"
        variant="soft"
        icon="i-lucide-alert-triangle"
        :description="updateErrorBanner"
      >
        <template #actions>
          <UButton
            size="xs"
            color="warning"
            variant="outline"
            :label="t('apps.developerDocs.retry')"
            @click="runSync"
          />
        </template>
      </UAlert>
    </div>

    <!-- 初回ロード中画面 -->
    <div
      v-if="isInitialLoading"
      class="flex flex-1 items-center justify-center p-6"
    >
      <div class="w-full max-w-md space-y-4 rounded-xl border border-default bg-elevated p-6 text-center">
        <UIcon
          name="i-lucide-book-open"
          class="mx-auto size-10 text-primary"
        />
        <div class="space-y-1">
          <h2 class="text-base font-bold text-highlighted">
            {{ t('apps.developerDocs.syncTitle') }}
          </h2>
          <p class="text-xs leading-relaxed text-muted">
            {{ t('apps.developerDocs.syncDescription') }}
          </p>
        </div>
        <div class="space-y-1.5 text-left">
          <div class="flex items-center justify-between text-xs text-muted">
            <span>{{ syncPhaseMessage }}</span>
            <span class="font-mono">{{ progressPercent }}%</span>
          </div>
          <UProgress
            :model-value="progressPercent"
            size="sm"
          />
        </div>
      </div>
    </div>

    <!-- 初回取得失敗画面（不完全データは完了扱いしない） -->
    <div
      v-else-if="isInitialError"
      class="flex flex-1 items-center justify-center p-6"
    >
      <div class="w-full max-w-md space-y-4">
        <UAlert
          color="error"
          variant="soft"
          icon="i-lucide-wifi-off"
          :title="t('apps.developerDocs.initialSyncFailedTitle')"
          :description="syncState.errorMessage || t('apps.developerDocs.initialSyncFailedDescription')"
        />
        <div class="flex justify-center">
          <UButton
            color="primary"
            icon="i-lucide-refresh-cw"
            :label="t('apps.developerDocs.retry')"
            @click="runSync"
          />
        </div>
      </div>
    </div>

    <!-- 3 カラムメイン本体 -->
    <div
      v-else-if="catalog"
      :class="['docs-workspace', { 'docs-nav-hidden': !desktopNavVisible }]"
    >
      <!-- 左ナビゲーション（デスクトップ固定） -->
      <aside class="docs-sidebar">
        <DocsNavTree
          :sections="navSections"
          :active-page-id="currentPageId"
          :locale="docsLocale"
          @navigate="payload => openPage(payload.pageId, payload.anchor)"
        />
      </aside>

      <!-- 中央本文スクロール領域 -->
      <main
        ref="mainScrollRef"
        class="docs-main-scroll"
      >
        <div class="docs-article-container">
          <div
            v-if="notFoundPageId"
            class="space-y-4 py-10"
          >
            <UAlert
              color="warning"
              variant="soft"
              icon="i-lucide-file-question"
              :title="t('apps.developerDocs.notFoundTitle')"
              :description="t('apps.developerDocs.notFoundDescription', { pageId: notFoundPageId })"
            />
            <div class="flex flex-wrap gap-2">
              <UButton
                color="primary"
                icon="i-lucide-home"
                :label="t('apps.developerDocs.backToHome')"
                @click="openPage(DEFAULT_PAGE_ID)"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-search"
                :label="t('apps.developerDocs.searchTitle')"
                @click="searchModalOpen = true"
              />
            </div>
          </div>

          <DocsArticleView
            v-else-if="currentPage"
            :page="currentPage"
            :locale="docsLocale"
            :api-group="currentApiGroup"
            :prev-page="siblingPages.prev"
            :next-page="siblingPages.next"
            :version="catalog.version"
            :commit="catalog.commit"
            :missing-anchor="missingAnchor"
            :on-copy-code="handleCopyCode"
            @navigate="payload => openPage(payload.pageId, payload.anchor)"
            @external-link="handleExternalLink"
          />
        </div>
      </main>

      <!-- 右ページ内目次（ワイド幅固定） -->
      <aside class="docs-toc-pane">
        <DocsToc
          :headings="combinedHeadings"
          :active-anchor="activeAnchor"
          :locale="docsLocale"
          @select="anchor => scrollToAnchor(anchor)"
        />
      </aside>

      <!-- 狭幅 / モバイル用 左ナビドロワー -->
      <Transition name="docs-drawer-fade">
        <div
          v-if="mobileNavOpen"
          class="docs-drawer-backdrop"
          @click.self="mobileNavOpen = false"
        >
          <aside class="docs-drawer docs-drawer-left">
            <div class="mb-3 flex items-center justify-between border-b border-default pb-2">
              <span class="text-xs font-semibold uppercase tracking-wider text-muted">
                {{ t('apps.developerDocs.name') }}
              </span>
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-lucide-x"
                class="justify-center"
                :aria-label="t('apps.developerDocs.close')"
                @click="mobileNavOpen = false"
              />
            </div>
            <DocsNavTree
              :sections="navSections"
              :active-page-id="currentPageId"
              :locale="docsLocale"
              @navigate="payload => openPage(payload.pageId, payload.anchor)"
            />
          </aside>
        </div>
      </Transition>

      <!-- 中・狭幅用 右目次ドロワー -->
      <Transition name="docs-drawer-fade">
        <div
          v-if="tocDrawerOpen"
          class="docs-drawer-backdrop"
          @click.self="tocDrawerOpen = false"
        >
          <aside class="docs-drawer docs-drawer-right">
            <div class="mb-3 flex items-center justify-between border-b border-default pb-2">
              <span class="text-xs font-semibold uppercase tracking-wider text-muted">
                {{ docsLocale === 'ja' ? 'このページの内容' : 'On this page' }}
              </span>
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-lucide-x"
                class="justify-center"
                :aria-label="t('apps.developerDocs.close')"
                @click="tocDrawerOpen = false"
              />
            </div>
            <DocsToc
              :headings="combinedHeadings"
              :active-anchor="activeAnchor"
              :locale="docsLocale"
              @select="anchor => { tocDrawerOpen = false; void scrollToAnchor(anchor) }"
            />
          </aside>
        </div>
      </Transition>
    </div>

    <!-- 全文検索モーダル -->
    <UModal
      v-model:open="searchModalOpen"
      :title="t('apps.developerDocs.searchTitle')"
      :ui="{ overlay: 'z-[10010]', content: 'z-[10011] max-w-xl' }"
    >
      <template #body>
        <DocsSearchPanel
          :index="searchIndex"
          :locale="docsLocale"
          autofocus
          @select="payload => openPage(payload.pageId, payload.anchor)"
          @close="searchModalOpen = false"
        />
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.developer-docs-app {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--ui-bg);
  color: var(--ui-text);
  outline: none;
}

.docs-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
  flex-shrink: 0;
}

.docs-toolbar-left,
.docs-toolbar-right {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.docs-mobile-nav-btn,
.docs-toc-toggle-btn {
  display: none;
}

.docs-workspace {
  position: relative;
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr) 210px;
}

.docs-workspace.docs-nav-hidden {
  grid-template-columns: minmax(0, 1fr) 210px;
}

.docs-workspace.docs-nav-hidden .docs-sidebar {
  display: none;
}

.docs-sidebar {
  overflow-y: auto;
  border-right: 1px solid var(--ui-border);
  padding: 0.9rem 0.75rem;
  background: var(--ui-bg-elevated);
}

.docs-main-scroll {
  overflow-y: auto;
  min-width: 0;
  padding: 1.5rem 1.75rem;
}

.docs-article-container {
  max-width: 48rem;
  margin: 0 auto;
}

.docs-toc-pane {
  overflow-y: auto;
  border-left: 1px solid var(--ui-border);
  padding: 1rem 0.85rem;
}

/* コンテナクエリ: 中幅（右目次を折りたたみ） */
@container (max-width: 980px) {
  .docs-workspace {
    grid-template-columns: 220px minmax(0, 1fr);
  }

  .docs-workspace.docs-nav-hidden {
    grid-template-columns: minmax(0, 1fr);
  }

  .docs-toc-pane {
    display: none;
  }

  .docs-toc-toggle-btn {
    display: inline-flex;
  }
}

/* コンテナクエリ: 狭幅 / モバイル（左右サイドバーをドロワー化） */
@container (max-width: 680px) {
  .docs-workspace,
  .docs-workspace.docs-nav-hidden {
    grid-template-columns: minmax(0, 1fr);
  }

  .docs-sidebar {
    display: none;
  }

  .docs-desktop-nav-btn {
    display: none;
  }

  .docs-mobile-nav-btn {
    display: inline-flex;
  }

  .docs-main-scroll {
    padding: 1rem;
  }

  .docs-toolbar-label,
  .docs-toolbar-kbd {
    display: none;
  }
}

.docs-drawer-backdrop {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  background: color-mix(in srgb, #000 40%, transparent);
}

.docs-drawer {
  width: min(270px, 84%);
  height: 100%;
  overflow-y: auto;
  background: var(--ui-bg-elevated);
  padding: 0.9rem 0.85rem;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);
}

.docs-drawer-left {
  border-right: 1px solid var(--ui-border);
}

.docs-drawer-right {
  margin-left: auto;
  border-left: 1px solid var(--ui-border);
}

.docs-drawer-fade-enter-active,
.docs-drawer-fade-leave-active {
  transition: opacity 0.16s ease;
}

.docs-drawer-fade-enter-from,
.docs-drawer-fade-leave-to {
  opacity: 0;
}
</style>
