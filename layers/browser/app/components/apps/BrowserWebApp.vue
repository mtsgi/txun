<script setup lang="ts">
import type { BrowserTab } from '../../types/browser'
import type { VirtualSiteMode } from '../../types/runtime'
import { normalizeLocalEntryPage, useBrowserStore } from '../../stores/browser'
import { formatVirtualLocalUrl } from '../../utils/address'
import { isWithinWebAppScope } from '../../utils/manifest'
import { isHtmlPath } from '../../utils/mime'
import BrowserDevTools from '../browser/BrowserDevTools.vue'
import BrowserExternalFrame from '../browser/BrowserExternalFrame.vue'
import BrowserLocalFrame from '../browser/BrowserLocalFrame.vue'
import BrowserSiteInfoPopover from '../browser/BrowserSiteInfoPopover.vue'

const { windowId } = defineProps<{ windowId: string }>()

const { t } = useI18n()
const browser = useBrowserStore()
const desktop = useDesktopStore()
const dialog = useWindowDialog(windowId)
const { notify } = useDesktopNotification()

const tabKey = `webapp-tab-${windowId}`
const webAppId = computed(() => String(desktop.getWindowById(windowId)?.args?.webAppId ?? ''))
const record = computed(() => browser.webApps.find(w => w.id === webAppId.value))

const currentPage = ref('/index.html')
const currentQuery = ref('')
const currentHash = ref('')
const currentMode = ref<VirtualSiteMode>('static')
const currentTitle = ref('')
const isLoading = ref(false)
const hasActivity = ref(false)
const revision = ref(0)
const showSiteInfo = ref(false)
const showDevTools = ref(false)
const deviceWidth = ref<number | null>(null)
const deviceHeight = ref<number | null>(null)
const outOfScopeTarget = ref<{ url: string, label: string } | null>(null)

const entryPage = computed(() => {
  const rec = record.value
  if (!rec || rec.kind !== 'local') return '/index.html'
  const start = rec.startUrl || '/index.html'
  const qIdx = start.indexOf('?')
  const hIdx = start.indexOf('#')
  const pathEnd = Math.min(qIdx === -1 ? start.length : qIdx, hIdx === -1 ? start.length : hIdx)
  const startPath = start.slice(0, pathEnd) || '/index.html'
  const cleanStart = startPath.startsWith('/') ? startPath : `/${startPath}`
  if (isHtmlPath(cleanStart)) return cleanStart
  const project = browser.projects.find(p => p.siteId === rec.siteId)
  if (project) return normalizeLocalEntryPage(project.entryPage)
  return '/index.html'
})

const isWindowVisible = computed(() => {
  const win = desktop.getWindowById(windowId)
  return Boolean(win && !win.isMinimized && win.virtualDesktopId === desktop.activeVirtualDesktopId)
})

const currentUrl = computed(() => {
  const rec = record.value
  if (!rec) return ''
  if (rec.kind === 'local' && rec.rootRef) {
    return formatVirtualLocalUrl(rec.rootRef, currentPage.value, currentQuery.value, currentHash.value)
  }
  return rec.startUrl
})

// SiteInfo / DevTools 再利用用の仮想 BrowserTab 射影
const virtualTab = computed<BrowserTab | null>(() => {
  const rec = record.value
  if (!rec) return null
  return {
    id: tabKey,
    kind: rec.kind === 'local' ? 'local' : 'web',
    url: currentUrl.value,
    inputUrl: currentUrl.value,
    title: currentTitle.value || rec.name,
    pinned: false,
    isLoading: isLoading.value,
    suspended: false,
    lazy: false,
    hasUserActivity: hasActivity.value,
    lastActiveAt: Date.now(),
    history: [],
    historyIndex: 0,
    localRoot: rec.rootRef,
    localPage: currentPage.value,
    localEntryPage: entryPage.value,
    localQuery: currentQuery.value,
    localHash: currentHash.value,
    localMode: currentMode.value,
    liveReload: false,
    revision: revision.value
  }
})

watch(record, (rec) => {
  if (!rec) return
  currentTitle.value = rec.name
  if (rec.kind === 'local') {
    const start = rec.startUrl || '/index.html'
    const qIdx = start.indexOf('?')
    const hIdx = start.indexOf('#')
    const pathEnd = Math.min(qIdx === -1 ? start.length : qIdx, hIdx === -1 ? start.length : hIdx)
    const rawPath = start.slice(0, pathEnd) || '/index.html'
    currentPage.value = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
    currentQuery.value = qIdx !== -1 ? start.slice(qIdx, hIdx !== -1 && hIdx > qIdx ? hIdx : undefined) : ''
    currentHash.value = hIdx !== -1 ? start.slice(hIdx) : ''
    currentMode.value = rec.mode ?? 'static'
  }
  const win = desktop.getWindowById(windowId)
  if (win) {
    win.title = rec.name
    win.icon = rec.icon || 'i-lucide-app-window'
    win.iconUrl = rec.iconUrl
    win.themeColor = rec.themeColor
  }
}, { immediate: true })

function reloadApp(): void {
  outOfScopeTarget.value = null
  isLoading.value = true
  revision.value++
}

function openTargetInBrowser(targetUrl?: string): void {
  const browserApp = desktop.apps.find(a => a.id === 'browser')
  if (!browserApp) return
  const url = targetUrl || currentUrl.value
  if (!url) return
  outOfScopeTarget.value = null
  desktop.openWindow(browserApp, { args: { openUrl: url } }, true)
}

function onLocalNavigate(payload: { path: string, query: string, hash: string }): void {
  const rec = record.value
  if (!rec || rec.kind !== 'local' || !rec.rootRef) return
  const cleanPath = payload.path.startsWith('/') ? payload.path : `/${payload.path}`
  if (!isWithinWebAppScope('local', rec.scope, cleanPath)) {
    const targetUrl = formatVirtualLocalUrl(rec.rootRef, cleanPath, payload.query, payload.hash)
    outOfScopeTarget.value = { url: targetUrl, label: cleanPath }
    return
  }
  outOfScopeTarget.value = null
  currentPage.value = cleanPath
  currentQuery.value = payload.query
  currentHash.value = payload.hash
}

function onLocalHistoryChange(payload: { mode: 'push' | 'replace', path: string, query: string, hash: string }): void {
  const rec = record.value
  if (!rec || rec.kind !== 'local' || !rec.rootRef) return
  const cleanPath = payload.path.startsWith('/') ? payload.path : `/${payload.path}`
  if (!isWithinWebAppScope('local', rec.scope, cleanPath)) {
    const targetUrl = formatVirtualLocalUrl(rec.rootRef, cleanPath, payload.query, payload.hash)
    outOfScopeTarget.value = { url: targetUrl, label: cleanPath }
    return
  }
  outOfScopeTarget.value = null
  currentPage.value = cleanPath
  currentQuery.value = payload.query
  currentHash.value = payload.hash
}

function onLocalNavigateExternal(url: string): void {
  outOfScopeTarget.value = { url, label: url }
}

async function copyUrl(url: string): Promise<void> {
  try {
    await navigator.clipboard?.writeText(url)
    notify(t('apps.browser.urlCopied'), { type: 'info' })
  } catch {
    // ignore
  }
}

const menuItems = computed(() => [
  [
    {
      label: t('apps.browser.webAppReload'),
      icon: 'i-lucide-refresh-cw',
      onSelect: () => reloadApp()
    },
    {
      label: t('apps.browser.siteInfo'),
      icon: 'i-lucide-shield',
      onSelect: () => { showSiteInfo.value = !showSiteInfo.value }
    },
    ...(record.value?.kind === 'local'
      ? [{
          label: t('apps.browser.devtools'),
          icon: 'i-lucide-terminal-square',
          onSelect: () => { showDevTools.value = !showDevTools.value }
        }]
      : [])
  ],
  [
    {
      label: t('apps.browser.webAppOpenInBrowser'),
      icon: 'i-lucide-globe',
      onSelect: () => openTargetInBrowser()
    },
    {
      label: t('apps.browser.copyUrl'),
      icon: 'i-lucide-copy',
      onSelect: () => copyUrl(currentUrl.value)
    }
  ]
])

// 独立 Web アプリも終了ガードに対応（サイトデータ削除・登録解除時の編集保護）
useWindowCloseGuard(windowId, async () => {
  if (!hasActivity.value) return true
  return dialog.confirm({
    title: t('apps.browser.closeGuardActivityTitle'),
    description: t('apps.browser.closeGuardActivityDesc'),
    destructive: true
  })
})

onMounted(async () => {
  await browser.initialize()
})

onBeforeUnmount(() => {
  browser.clearDevToolsForTab(tabKey)
})
</script>

<template>
  <div class="webapp-shell">
    <div
      v-if="!record"
      class="missing-screen"
    >
      <UIcon
        name="i-lucide-app-window"
        class="size-8 text-muted"
      />
      <p>{{ t('apps.browser.webAppMissing') }}</p>
    </div>

    <template v-else>
      <!-- アドレスバー・タブバーを省略した独立 Web アプリ用コンパクトヘッダー -->
      <header
        class="webapp-bar"
        :style="record.themeColor ? { borderBottomColor: record.themeColor } : undefined"
      >
        <div class="webapp-identity">
          <img
            v-if="record.iconUrl"
            :src="record.iconUrl"
            alt=""
            class="webapp-icon-img"
          >
          <UIcon
            v-else
            :name="record.icon || 'i-lucide-app-window'"
            class="size-4 shrink-0 text-primary"
          />
          <span class="webapp-title">{{ currentTitle || record.name }}</span>
          <UBadge
            size="xs"
            :color="record.kind === 'local' ? 'primary' : 'neutral'"
            variant="subtle"
          >
            {{ record.kind === 'local' ? t('apps.browser.siteTypeLocal') : t('apps.browser.siteTypeExternal') }}
          </UBadge>
        </div>

        <div class="webapp-actions">
          <UTooltip :text="t('apps.browser.webAppReload')">
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-refresh-cw"
              :aria-label="t('apps.browser.webAppReload')"
              @click="reloadApp"
            />
          </UTooltip>
          <UTooltip :text="t('apps.browser.siteInfo')">
            <UButton
              size="xs"
              :variant="showSiteInfo ? 'soft' : 'ghost'"
              :color="showSiteInfo ? 'primary' : 'neutral'"
              icon="i-lucide-shield"
              :aria-label="t('apps.browser.siteInfo')"
              @click="showSiteInfo = !showSiteInfo"
            />
          </UTooltip>
          <UTooltip
            v-if="record.kind === 'local'"
            :text="t('apps.browser.devtools')"
          >
            <UButton
              size="xs"
              :variant="showDevTools ? 'soft' : 'ghost'"
              :color="showDevTools ? 'primary' : 'neutral'"
              icon="i-lucide-terminal-square"
              class="hide-narrow"
              :aria-label="t('apps.browser.devtools')"
              @click="showDevTools = !showDevTools"
            />
          </UTooltip>
          <UTooltip :text="t('apps.browser.webAppOpenInBrowser')">
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-globe"
              class="hide-narrow"
              :aria-label="t('apps.browser.webAppOpenInBrowser')"
              @click="openTargetInBrowser()"
            />
          </UTooltip>
          <UDropdownMenu :items="menuItems">
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-ellipsis-vertical"
              :aria-label="t('apps.browser.openFileMenu')"
            />
          </UDropdownMenu>
        </div>
      </header>

      <!-- スコープ外遷移バナー（TxunOS 内で Browser タブへ引き渡す） -->
      <div
        v-if="outOfScopeTarget"
        class="scope-banner"
      >
        <UIcon
          name="i-lucide-compass"
          class="size-4 shrink-0 text-warning"
        />
        <div class="scope-banner-text">
          <strong>{{ t('apps.browser.webAppOutOfScopeTitle') }}:</strong>
          {{ t('apps.browser.webAppOutOfScopeDesc', { target: outOfScopeTarget.label, scope: record.scope }) }}
        </div>
        <div class="scope-banner-actions">
          <UButton
            size="xs"
            color="primary"
            variant="soft"
            icon="i-lucide-globe"
            :label="t('apps.browser.webAppOpenInBrowser')"
            @click="openTargetInBrowser(outOfScopeTarget.url)"
          />
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-x"
            @click="outOfScopeTarget = null"
          />
        </div>
      </div>

      <!-- 外部 Web アプリのスコープ監視制約の正直な明示 -->
      <div
        v-if="record.kind === 'external' && showSiteInfo"
        class="external-scope-note"
      >
        <UIcon
          name="i-lucide-info"
          class="size-3.5 shrink-0"
        />
        <span>{{ t('apps.browser.webAppExternalScopeNote') }}</span>
      </div>

      <div class="webapp-workspace">
        <div class="webapp-viewport">
          <BrowserLocalFrame
            v-if="record.kind === 'local' && record.rootRef"
            :window-id="windowId"
            :tab-id="tabKey"
            :root-ref="record.rootRef"
            :page-path="currentPage"
            :entry-page="entryPage"
            :query="currentQuery"
            :hash="currentHash"
            :mode="currentMode"
            :revision="revision"
            :visible="isWindowVisible"
            :device-width="showDevTools ? deviceWidth : null"
            :device-height="showDevTools ? deviceHeight : null"
            is-web-app
            @title="currentTitle = $event || record.name"
            @navigate-local="onLocalNavigate"
            @navigate-external="onLocalNavigateExternal"
            @history-change="onLocalHistoryChange"
            @loading-change="isLoading = $event"
            @activity="hasActivity = $event"
          />
          <BrowserExternalFrame
            v-else
            :url="record.startUrl"
            :title="record.name"
            :revision="revision"
            @loaded="isLoading = false"
            @retry="reloadApp"
            @copy-url="copyUrl"
          />

          <div
            v-if="showSiteInfo && virtualTab"
            class="webapp-drawer"
          >
            <BrowserSiteInfoPopover
              :window-id="windowId"
              :tab="virtualTab"
              @close="showSiteInfo = false"
              @change-mode="currentMode = $event; revision++"
            />
          </div>
        </div>

        <BrowserDevTools
          v-if="showDevTools && virtualTab && record.kind === 'local'"
          :window-id="windowId"
          :tab="virtualTab"
          :device-width="deviceWidth"
          :device-height="deviceHeight"
          class="devtools-dock"
          @close="showDevTools = false"
          @update:device-width="deviceWidth = $event"
          @update:device-height="deviceHeight = $event"
        />
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.webapp-shell {
  container-type: inline-size;
  container-name: browser;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: var(--ui-bg);
}

.missing-screen {
  flex: 1 1 0%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: var(--ui-text-muted);
  font-size: 0.875rem;
}

.webapp-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.25rem 0.5rem;
  background: var(--ui-bg-elevated);
  border-bottom: 2px solid var(--ui-border);
  flex-shrink: 0;
}

.webapp-identity {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
}

.webapp-icon-img {
  width: 1rem;
  height: 1rem;
  border-radius: 0.25rem;
  object-fit: cover;
  flex-shrink: 0;
}

.webapp-title {
  font-size: 0.8125rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.webapp-actions {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  flex-shrink: 0;
}

.scope-banner {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.625rem;
  background: color-mix(in srgb, var(--ui-warning) 10%, var(--ui-bg-elevated));
  border-bottom: 1px solid var(--ui-border);
  font-size: 0.75rem;
  flex-wrap: wrap;
}

.scope-banner-text {
  flex: 1 1 200px;
  min-width: 0;
}

.scope-banner-actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
}

.external-scope-note {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.3rem 0.625rem;
  background: var(--ui-bg-muted);
  border-bottom: 1px solid var(--ui-border);
  font-size: 0.72rem;
  color: var(--ui-text-muted);
}

.webapp-workspace {
  position: relative;
  flex: 1 1 0%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.webapp-viewport {
  position: relative;
  flex: 1 1 0%;
  min-height: 0;
  overflow: hidden;
}

.webapp-drawer {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 25;
  width: min(360px, 100%);
  background: var(--ui-bg-elevated);
  border-left: 1px solid var(--ui-border);
  box-shadow: -8px 0 24px rgba(0, 0, 0, 0.2);
  display: flex;
  flex-direction: column;
}

.devtools-dock {
  flex-shrink: 0;
}

@container browser (max-width: 480px) {
  .hide-narrow {
    display: none;
  }

  .webapp-drawer {
    inset: 0;
    width: 100%;
    border-left: none;
  }

  .devtools-dock {
    position: absolute;
    inset: 0;
    z-index: 30;
    height: 100% !important;
  }
}
</style>
