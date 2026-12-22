<script setup lang="ts">
import type { BrowserTab } from '../../types/browser'
import { useBrowserStore } from '../../stores/browser'
import { formatVirtualLocalUrl } from '../../utils/address'

const props = defineProps<{
  tab: BrowserTab
  canGoBack: boolean
  canGoForward: boolean
  isBookmarked: boolean
  showDevTools: boolean
  showSettings: boolean
  showSiteInfo: boolean
  showDownloads: boolean
  activeDownloadsCount: number
  isRegisteredWebApp: boolean
}>()

const emit = defineEmits<{
  back: []
  forward: []
  refresh: []
  home: []
  navigate: [value: string]
  copyUrl: []
  toggleBookmark: []
  toggleSiteInfo: []
  toggleDevTools: []
  toggleDownloads: []
  toggleSettings: []
  openWebAppDialog: []
  openLocalFile: []
  openLocalFolder: []
  downloadCurrent: []
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const inputRef = ref<{ input?: HTMLInputElement } | null>(null)
const isFocused = ref(false)
const highlightedIndex = ref(-1)
const draftUrl = ref(props.tab.inputUrl)

watch(() => [props.tab.id, props.tab.inputUrl], () => {
  draftUrl.value = props.tab.inputUrl
})

interface SuggestionItem {
  id: string
  kind: 'bookmark' | 'history' | 'project'
  title: string
  url: string
  icon: string
}

const suggestions = computed<SuggestionItem[]>(() => {
  if (!isFocused.value) return []
  const q = draftUrl.value.trim().toLowerCase()
  const items: SuggestionItem[] = []
  const seen = new Set<string>()

  for (const project of browser.projects) {
    const label = `${project.name} ${project.rootRef.mountId}:${project.rootRef.path}`.toLowerCase()
    if (q && !label.includes(q)) continue
    const url = formatVirtualLocalUrl(project.rootRef, project.entryPage)
    if (seen.has(url)) continue
    seen.add(url)
    items.push({ id: `p:${project.id}`, kind: 'project', title: project.name, url, icon: 'i-lucide-folder-code' })
    if (items.length >= 4) break
  }

  for (const bm of browser.bookmarks) {
    if (q && !bm.url.toLowerCase().includes(q) && !bm.title.toLowerCase().includes(q)) continue
    if (seen.has(bm.url)) continue
    seen.add(bm.url)
    items.push({ id: `b:${bm.url}`, kind: 'bookmark', title: bm.title || bm.url, url: bm.url, icon: 'i-lucide-bookmark' })
    if (items.length >= 8) break
  }

  for (const h of browser.history) {
    if (q && !h.url.toLowerCase().includes(q) && !h.title.toLowerCase().includes(q)) continue
    if (seen.has(h.url)) continue
    seen.add(h.url)
    items.push({ id: `h:${h.id}`, kind: 'history', title: h.title || h.url, url: h.url, icon: 'i-lucide-clock' })
    if (items.length >= 12) break
  }

  return items
})

const siteBadgeIcon = computed(() => {
  if (props.tab.kind === 'local') return 'i-lucide-folder-code'
  if (props.tab.kind === 'web') return props.tab.url.startsWith('https://') ? 'i-lucide-lock' : 'i-lucide-shield-alert'
  return 'i-lucide-house'
})

function onSubmit(): void {
  if (highlightedIndex.value >= 0 && suggestions.value[highlightedIndex.value]) {
    const picked = suggestions.value[highlightedIndex.value]!
    isFocused.value = false
    highlightedIndex.value = -1
    draftUrl.value = picked.url
    emit('navigate', picked.url)
    return
  }
  isFocused.value = false
  highlightedIndex.value = -1
  emit('navigate', draftUrl.value)
}

function selectSuggestion(item: SuggestionItem): void {
  isFocused.value = false
  highlightedIndex.value = -1
  draftUrl.value = item.url
  emit('navigate', item.url)
}

function onBlur(): void {
  setTimeout(() => {
    isFocused.value = false
  }, 150)
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'ArrowDown' && suggestions.value.length > 0) {
    e.preventDefault()
    highlightedIndex.value = (highlightedIndex.value + 1) % suggestions.value.length
  } else if (e.key === 'ArrowUp' && suggestions.value.length > 0) {
    e.preventDefault()
    highlightedIndex.value = highlightedIndex.value <= 0 ? suggestions.value.length - 1 : highlightedIndex.value - 1
  } else if (e.key === 'Escape') {
    isFocused.value = false
    highlightedIndex.value = -1
  } else if (e.key === 'Enter') {
    e.preventDefault()
    onSubmit()
  }
}

const overflowMenuItems = computed(() => [
  [
    { label: t('apps.browser.home'), icon: 'i-lucide-house', onSelect: () => emit('home') },
    { label: t('apps.browser.copyUrl'), icon: 'i-lucide-copy', disabled: !props.tab.url, onSelect: () => emit('copyUrl') },
    {
      label: props.isBookmarked ? t('apps.browser.removeBookmark') : t('apps.browser.addBookmark'),
      icon: props.isBookmarked ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark',
      disabled: props.tab.kind === 'home',
      onSelect: () => emit('toggleBookmark')
    }
  ],
  [
    { label: t('apps.browser.homeOpenLocalFile'), icon: 'i-lucide-file-code', onSelect: () => emit('openLocalFile') },
    { label: t('apps.browser.homeOpenLocalFolder'), icon: 'i-lucide-folder-code', onSelect: () => emit('openLocalFolder') },
    {
      label: props.isRegisteredWebApp ? t('apps.browser.webAppEdit') : t('apps.browser.webAppInstall'),
      icon: 'i-lucide-app-window',
      disabled: props.tab.kind === 'home',
      onSelect: () => emit('openWebAppDialog')
    },
    {
      label: t('apps.browser.downloadCurrent'),
      icon: 'i-lucide-download',
      disabled: props.tab.kind === 'home',
      onSelect: () => emit('downloadCurrent')
    }
  ],
  [
    { label: t('apps.browser.devtools'), icon: 'i-lucide-terminal-square', onSelect: () => emit('toggleDevTools') },
    { label: t('apps.browser.downloads'), icon: 'i-lucide-folder-down', onSelect: () => emit('toggleDownloads') },
    { label: t('apps.browser.settingsTitle'), icon: 'i-lucide-settings', onSelect: () => emit('toggleSettings') }
  ]
])

defineExpose({
  focusAddress: () => {
    const el = inputRef.value?.input
    if (el) {
      el.focus()
      el.select()
    }
  }
})
</script>

<template>
  <div class="toolbar">
    <div class="nav-btns">
      <UTooltip :text="t('apps.browser.back')">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-arrow-left"
          :aria-label="t('apps.browser.back')"
          :disabled="!canGoBack"
          @click="emit('back')"
        />
      </UTooltip>
      <UTooltip :text="t('apps.browser.forward')">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-arrow-right"
          :aria-label="t('apps.browser.forward')"
          :disabled="!canGoForward"
          @click="emit('forward')"
        />
      </UTooltip>
      <UTooltip :text="t('apps.browser.refresh')">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :aria-label="t('apps.browser.refresh')"
          @click="emit('refresh')"
        />
      </UTooltip>
      <UTooltip :text="t('apps.browser.home')">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-house"
          class="hide-narrow"
          :aria-label="t('apps.browser.home')"
          @click="emit('home')"
        />
      </UTooltip>
    </div>

    <!-- 統合アドレスバー -->
    <div class="address-wrap">
      <div class="address-bar">
        <UTooltip :text="t('apps.browser.siteInfo')">
          <UButton
            size="xs"
            :variant="showSiteInfo ? 'soft' : 'ghost'"
            :color="tab.kind === 'local' ? 'primary' : 'neutral'"
            :icon="siteBadgeIcon"
            :disabled="tab.kind === 'home'"
            :aria-label="t('apps.browser.siteInfo')"
            @click="emit('toggleSiteInfo')"
          />
        </UTooltip>
        <UInput
          ref="inputRef"
          v-model="draftUrl"
          size="sm"
          :placeholder="t('apps.browser.addressBar')"
          class="address-input"
          @focus="isFocused = true; ($event.target as HTMLInputElement).select()"
          @blur="onBlur"
          @keydown="onKeyDown"
        />
        <UTooltip
          v-if="tab.url"
          :text="t('apps.browser.copyUrl')"
        >
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-copy"
            class="hide-narrow"
            :aria-label="t('apps.browser.copyUrl')"
            @click="emit('copyUrl')"
          />
        </UTooltip>
      </div>

      <!-- 補完候補ドロップダウン -->
      <div
        v-if="suggestions.length > 0"
        class="suggestions-dropdown"
        role="listbox"
      >
        <button
          v-for="(item, idx) in suggestions"
          :key="item.id"
          type="button"
          role="option"
          :aria-selected="idx === highlightedIndex"
          :class="['suggestion-item', { 'is-highlighted': idx === highlightedIndex }]"
          @mousedown.prevent="selectSuggestion(item)"
        >
          <UIcon
            :name="item.icon"
            class="size-3.5 shrink-0 text-muted"
          />
          <span class="suggestion-title">{{ item.title }}</span>
          <span class="suggestion-url">{{ item.url }}</span>
        </button>
      </div>
    </div>

    <!-- 右側アクション -->
    <div class="toolbar-actions">
      <UTooltip :text="isBookmarked ? t('apps.browser.removeBookmark') : t('apps.browser.addBookmark')">
        <UButton
          size="xs"
          :variant="isBookmarked ? 'soft' : 'ghost'"
          :color="isBookmarked ? 'warning' : 'neutral'"
          :icon="isBookmarked ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark'"
          class="hide-narrow"
          :disabled="tab.kind === 'home'"
          :aria-label="isBookmarked ? t('apps.browser.removeBookmark') : t('apps.browser.addBookmark')"
          @click="emit('toggleBookmark')"
        />
      </UTooltip>
      <UTooltip :text="isRegisteredWebApp ? t('apps.browser.webAppEdit') : t('apps.browser.webAppInstall')">
        <UButton
          size="xs"
          :variant="isRegisteredWebApp ? 'soft' : 'ghost'"
          :color="isRegisteredWebApp ? 'info' : 'neutral'"
          icon="i-lucide-app-window"
          class="hide-compact"
          :disabled="tab.kind === 'home'"
          :aria-label="t('apps.browser.webAppInstall')"
          @click="emit('openWebAppDialog')"
        />
      </UTooltip>
      <UTooltip :text="t('apps.browser.devtools')">
        <UButton
          size="xs"
          :variant="showDevTools ? 'soft' : 'ghost'"
          :color="showDevTools ? 'primary' : 'neutral'"
          icon="i-lucide-terminal-square"
          class="hide-compact"
          :aria-label="t('apps.browser.devtools')"
          @click="emit('toggleDevTools')"
        />
      </UTooltip>
      <UTooltip :text="t('apps.browser.downloads')">
        <UButton
          size="xs"
          :variant="showDownloads ? 'soft' : 'ghost'"
          :color="activeDownloadsCount > 0 ? 'primary' : 'neutral'"
          icon="i-lucide-download"
          class="hide-compact"
          :aria-label="t('apps.browser.downloads')"
          @click="emit('toggleDownloads')"
        />
      </UTooltip>
      <UTooltip :text="t('apps.browser.settingsTitle')">
        <UButton
          size="xs"
          :variant="showSettings ? 'soft' : 'ghost'"
          :color="showSettings ? 'primary' : 'neutral'"
          icon="i-lucide-settings"
          class="hide-narrow"
          :aria-label="t('apps.browser.settingsTitle')"
          @click="emit('toggleSettings')"
        />
      </UTooltip>
      <UDropdownMenu :items="overflowMenuItems">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-ellipsis-vertical"
          :aria-label="t('apps.browser.openFileMenu')"
        />
      </UDropdownMenu>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.3125rem 0.5rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
  flex-shrink: 0;
  position: relative;
}

.nav-btns,
.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  flex-shrink: 0;
}

.address-wrap {
  position: relative;
  flex: 1 1 0%;
  min-width: 0;
}

.address-bar {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  background: var(--ui-bg);
  border: 1px solid var(--ui-border);
  border-radius: calc(var(--ui-radius) * 1.5);
  padding: 0 0.25rem;
}

.address-input {
  flex: 1 1 0%;
  min-width: 0;
  :deep(input) {
    border: none !important;
    background: transparent !important;
    box-shadow: none !important;
    padding-inline: 0.25rem;
    font-size: 0.8125rem;
  }
}

.suggestions-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: 30;
  background: var(--ui-bg-elevated);
  border: 1px solid var(--ui-border);
  border-radius: 0.5rem;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.25);
  max-height: 16rem;
  overflow-y: auto;
  padding: 0.25rem;
}

.suggestion-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  border: none;
  border-radius: 0.375rem;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 0.75rem;
  text-align: left;

  &:hover,
  &.is-highlighted {
    background: var(--ui-bg-accented);
  }
}

.suggestion-title {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 45%;
}

.suggestion-url {
  flex: 1 1 0%;
  color: var(--ui-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@container browser (max-width: 560px) {
  .hide-compact {
    display: none;
  }
}

@container browser (max-width: 400px) {
  .hide-narrow {
    display: none;
  }
}
</style>
