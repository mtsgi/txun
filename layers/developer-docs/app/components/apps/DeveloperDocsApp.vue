<script setup lang="ts">
import '../../../generated/viewer/styles.css'
import DocsNavTree from '../../../generated/viewer/components/DocsNavTree.vue'
import DocsToc from '../../../generated/viewer/components/DocsToc.vue'
import DocsArticleView from '../../../generated/viewer/components/DocsArticleView.vue'
import DocsSearchPanel from '../../../generated/viewer/components/DocsSearchPanel.vue'
import { readDocsIntentUrl } from '../../../generated/viewer/location'
import { defaultPageId, docsHeadings, docsSections, resolveDocsLocation } from '../../../generated/viewer/navigation'
import type { DocsBundle, DocsLocation } from '../../../generated/viewer/types'
import { downloadDocs, readDocsManifest, readSavedDocs, saveDocs } from '../../offline'
import { prepareDocsShell } from '../../shell-cache'

const { windowId } = defineProps<{ windowId: string }>()
const { t, locale, loadLocaleMessages } = useI18n()
const { notify } = useDesktopNotification()
const { copyText } = useClipboard()
const nuxt = useNuxtApp()
const { app } = useRuntimeConfig()

type Phase = 'idle' | 'checking' | 'downloading' | 'verifying' | 'ready' | 'online' | 'error'

const docsLocale = computed(() => locale.value === 'en' ? 'en' : 'ja')
const catalog = useState<DocsBundle | undefined>('developer-docs:bundle')
const digest = useState('developer-docs:digest', () => '')
const phase = useState<Phase>('developer-docs:phase', () => 'idle')
const progressPercent = useState('developer-docs:progress', () => 0)
const failure = useState<'sync' | 'shell'>('developer-docs:failure', () => 'sync')
const isOnline = ref(true)
const currentPageId = ref(defaultPageId)
const activeAnchor = ref('')
const missingAnchor = ref('')
const pendingLocation = ref<DocsLocation>()
const desktopNavVisible = ref(true)
const mobileNavOpen = ref(false)
const tocDrawerOpen = ref(false)
const searchModalOpen = ref(false)
const mainScrollRef = ref<HTMLElement>()

const currentPage = computed(() => catalog.value?.editions[docsLocale.value].pages.find(page => page.id === currentPageId.value))
const notFoundPageId = computed(() => catalog.value && !currentPage.value ? currentPageId.value : undefined)
const navSections = computed(() => catalog.value ? docsSections(catalog.value, docsLocale.value) : [])
const currentApiGroup = computed(() => currentPage.value?.apiGroup ? catalog.value?.api?.[currentPage.value.apiGroup] : undefined)
const combinedHeadings = computed(() => catalog.value && currentPage.value ? docsHeadings(catalog.value, currentPage.value, docsLocale.value) : [])
const searchIndex = computed(() => catalog.value?.editions[docsLocale.value].search ?? null)
const siblingPages = computed(() => {
  const pages = navSections.value.flatMap(section => section.pages)
  const index = pages.findIndex(page => page.id === currentPageId.value)
  return { prev: index > 0 ? pages[index - 1] : undefined, next: index >= 0 ? pages[index + 1] : undefined }
})

const isSyncing = computed(() => ['checking', 'downloading', 'verifying'].includes(phase.value))
const isInitialLoading = computed(() => !catalog.value && (phase.value === 'idle' || isSyncing.value))
const isInitialError = computed(() => !catalog.value && phase.value === 'error')
const activeVersion = computed(() => catalog.value
  ? { version: catalog.value.version, commit: catalog.value.commit, contentHash: digest.value }
  : undefined)
const updateErrorBanner = computed(() => catalog.value && phase.value === 'error'
  ? t(failure.value === 'shell' ? 'apps.developerDocs.shellCheckFailed' : 'apps.developerDocs.updateFailedKeepExisting')
  : undefined)

const statusBadge = computed(() => {
  if (phase.value === 'error') return { label: t('apps.developerDocs.statusError'), color: 'warning' as const, icon: 'i-lucide-triangle-alert' }
  if (isSyncing.value || phase.value === 'idle') return { label: t('apps.developerDocs.statusUpdating'), color: 'neutral' as const, icon: 'i-lucide-loader-circle' }
  if (!isOnline.value && catalog.value) return { label: t('apps.developerDocs.statusViewingOffline'), color: 'neutral' as const, icon: 'i-lucide-cloud-off' }
  if (phase.value === 'ready') return { label: t('apps.developerDocs.statusOfflineReady'), color: 'success' as const, icon: 'i-lucide-check-circle-2' }
  return { label: t('apps.developerDocs.statusOnlineOnly'), color: 'neutral' as const, icon: 'i-lucide-globe' }
})
const syncPhaseMessage = computed(() => {
  if (phase.value === 'downloading') return t(catalog.value ? 'apps.developerDocs.syncUpdating' : 'apps.developerDocs.syncDownloading')
  if (phase.value === 'verifying') return t('apps.developerDocs.syncVerifyingRuntime')
  return t('apps.developerDocs.syncChecking')
})
const statusDetailText = computed(() => {
  if (isSyncing.value) return syncPhaseMessage.value
  if (phase.value === 'error') return updateErrorBanner.value || t('apps.developerDocs.initialSyncFailedDescription')
  return t(phase.value === 'ready' ? 'apps.developerDocs.offlineReadyDetail' : 'apps.developerDocs.onlineOnlyNoSw')
})

function resolveHref(pageId: string, anchor?: string): string {
  return `txun://docs/${pageId}${anchor ? '#' + anchor : ''}`
}

async function scrollToAnchor(anchor = ''): Promise<void> {
  missingAnchor.value = anchor && !combinedHeadings.value.some(heading => heading.id === anchor) ? anchor : ''
  activeAnchor.value = missingAnchor.value ? '' : anchor
  await nextTick()
  const scroll = mainScrollRef.value
  if (!scroll) return
  const target = activeAnchor.value ? scroll.querySelector<HTMLElement>(`[id="${CSS.escape(activeAnchor.value)}"]`) : null
  scroll.scrollTop = target ? scroll.scrollTop + target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 12 : 0
  if (target) {
    target.tabIndex = -1
    target.focus({ preventScroll: true })
  }
}

function openPage(pageId: string, anchor?: string): void {
  mobileNavOpen.value = false
  tocDrawerOpen.value = false
  searchModalOpen.value = false
  const target = { pageId, anchor }
  if (!catalog.value) {
    pendingLocation.value = target
    return
  }
  const resolved = resolveDocsLocation(catalog.value, target)
  currentPageId.value = resolved.pageId
  void scrollToAnchor(resolved.anchor)
}

watch(catalog, (current, previous) => {
  if (!current) return
  const pending = pendingLocation.value
  pendingLocation.value = undefined
  if (pending) openPage(pending.pageId, pending.anchor)
  else if (currentPageId.value === 'index' && current.schema === 2) openPage(defaultPageId)
  else if (!currentPage.value && (!previous || previous.schema !== current.schema)) openPage(defaultPageId)
})
watch(docsLocale, () => scrollToAnchor(activeAnchor.value))

useAppIntent(windowId, ({ items }, signal) => {
  for (const item of items) {
    if (signal.aborted || item.kind !== 'url') continue
    const target = readDocsIntentUrl(item.url)
    if (target) openPage(target.pageId, target.anchor)
    else notify(t('apps.developerDocs.invalidUrl'), { type: 'warning', icon: 'i-lucide-triangle-alert' })
  }
})

async function runSync(): Promise<void> {
  if (isSyncing.value) return
  phase.value = 'checking'
  failure.value = 'sync'
  progressPercent.value = 0
  const scope = new URL(app.baseURL.endsWith('/') ? app.baseURL : app.baseURL + '/', window.location.origin)
  const loadTranslations = () => nuxt.runWithContext(() => Promise.all([loadLocaleMessages('ja'), loadLocaleMessages('en')]))
  const shell = prepareDocsShell(scope, loadTranslations).catch(() => 'failed' as const)
  let savedComplete = false

  const update = async (): Promise<void> => {
    const saved = await readSavedDocs(scope).catch(() => undefined)
    if (saved) {
      catalog.value = saved.data
      digest.value = saved.digest
      savedComplete = true
    }
    if (!navigator.onLine) return
    const manifest = await readDocsManifest(scope)
    if (manifest.digest === saved?.digest) return
    phase.value = 'downloading'
    const fetched = await downloadDocs(scope, manifest, (value) => {
      progressPercent.value = value
    })
    if ((await readDocsManifest(scope)).digest !== manifest.digest) throw new Error('Documentation changed during download')
    try {
      await saveDocs(scope, fetched)
    } catch (error) {
      if (!catalog.value) {
        catalog.value = fetched.data
        digest.value = fetched.digest
      }
      throw error
    }
    catalog.value = fetched.data
    digest.value = fetched.digest
    savedComplete = true
  }

  try {
    if (navigator.locks) await navigator.locks.request(`txun-developer-docs:${scope.pathname}`, update)
    else await update()
    phase.value = 'verifying'
    const shellStatus = await shell
    if (catalog.value && shellStatus === 'failed') failure.value = 'shell'
    if (!catalog.value || shellStatus === 'failed') phase.value = 'error'
    else if (shellStatus === 'ready' && savedComplete) phase.value = 'ready'
    else phase.value = 'online'
    if (phase.value !== 'error') progressPercent.value = 100
  } catch {
    phase.value = 'error'
  }
}

async function handleCopyCode(code: string): Promise<void> {
  await copyText(code)
  notify(t('apps.developerDocs.copiedToast'), { type: 'success', icon: 'i-lucide-clipboard-check' })
}

function handleKeydown(event: KeyboardEvent): void {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || !catalog.value) return
  event.preventDefault()
  event.stopPropagation()
  searchModalOpen.value = true
}

function updateOnlineStatus(): void {
  isOnline.value = navigator.onLine
}

onMounted(() => {
  updateOnlineStatus()
  window.addEventListener('online', updateOnlineStatus)
  window.addEventListener('offline', updateOnlineStatus)
  void runSync()
})
onUnmounted(() => {
  window.removeEventListener('online', updateOnlineStatus)
  window.removeEventListener('offline', updateOnlineStatus)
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
            <span
              class="docs-toolbar-label"
              role="status"
            >{{ statusBadge.label }}</span>
          </UButton>
          <template #content>
            <div class="w-72 space-y-3 p-3.5 text-xs">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-highlighted">{{ statusBadge.label }}</span>
                <UBadge
                  v-if="activeVersion"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                  class="font-mono"
                >
                  v{{ activeVersion.version }}
                </UBadge>
              </div>
              <p class="leading-relaxed text-muted">
                {{ statusDetailText }}
              </p>
              <dl
                v-if="activeVersion"
                class="space-y-1 border-t border-default pt-2 font-mono text-[11px] text-muted"
              >
                <div class="flex justify-between gap-2">
                  <dt>{{ t('apps.developerDocs.commitLabel') }}</dt>
                  <dd class="text-highlighted">
                    {{ activeVersion.commit }}
                  </dd>
                </div>
                <div class="flex justify-between gap-2">
                  <dt>{{ t('apps.developerDocs.hashLabel') }}</dt>
                  <dd class="text-highlighted">
                    {{ activeVersion.contentHash }}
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
      v-if="catalog && isSyncing"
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
          :description="t('apps.developerDocs.initialSyncFailedDescription')"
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
          :resolve-href="resolveHref"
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
                @click="openPage(defaultPageId)"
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
            :resolve-href="resolveHref"
            @navigate="payload => openPage(payload.pageId, payload.anchor)"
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
              :resolve-href="resolveHref"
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
              @select="anchor => openPage(currentPageId, anchor)"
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
