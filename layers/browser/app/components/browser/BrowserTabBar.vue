<script setup lang="ts">
import type { BrowserTab } from '../../types/browser'
import { useBrowserStore } from '../../stores/browser'

const props = defineProps<{
  windowId: string
  tabs: BrowserTab[]
  activeTabId: string
}>()

const emit = defineEmits<{
  select: [tabId: string]
  add: []
  close: [tabId: string]
  reopenClosed: []
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const showTabSheet = ref(false)
const draggedIndex = ref<number | null>(null)

const otherWindowIds = computed(() =>
  browser.getBrowserWindowIds().filter(id => id !== props.windowId)
)

function tabDisplayTitle(tab: BrowserTab): string {
  if (tab.kind === 'home') return t('apps.browser.home')
  return tab.title || tab.url || t('apps.browser.newTab')
}

function tabIcon(tab: BrowserTab): string {
  if (tab.suspended) return 'i-lucide-moon'
  if (tab.kind === 'home') return 'i-lucide-house'
  if (tab.kind === 'local') return 'i-lucide-folder-code'
  return 'i-lucide-globe'
}

function tabContextItems(tab: BrowserTab, index: number) {
  const moveTargets = otherWindowIds.value.map((targetId, idx) => ({
    label: t('apps.browser.moveTabToWindow', { index: idx + 1 }),
    icon: 'i-lucide-app-window',
    onSelect: () => browser.moveTabToWindow(props.windowId, tab.id, targetId)
  }))

  return [
    [
      {
        label: tab.pinned ? t('apps.browser.unpinTab') : t('apps.browser.pinTab'),
        icon: tab.pinned ? 'i-lucide-pin-off' : 'i-lucide-pin',
        onSelect: () => browser.togglePinTab(props.windowId, tab.id)
      },
      {
        label: t('apps.browser.duplicateTab'),
        icon: 'i-lucide-copy-plus',
        onSelect: () => browser.duplicateTab(props.windowId, tab.id)
      },
      ...(tab.kind !== 'home'
        ? [{
            label: tab.suspended ? t('apps.browser.resumeTab') : t('apps.browser.suspendTab'),
            icon: tab.suspended ? 'i-lucide-play' : 'i-lucide-moon',
            onSelect: () => tab.suspended
              ? browser.unsuspendTab(props.windowId, tab.id)
              : browser.suspendTab(props.windowId, tab.id)
          }]
        : [])
    ],
    [
      {
        label: t('apps.browser.moveTabLeft'),
        icon: 'i-lucide-arrow-left',
        disabled: index <= 0,
        onSelect: () => browser.reorderTabs(props.windowId, index, index - 1)
      },
      {
        label: t('apps.browser.moveTabRight'),
        icon: 'i-lucide-arrow-right',
        disabled: index >= props.tabs.length - 1,
        onSelect: () => browser.reorderTabs(props.windowId, index, index + 1)
      },
      {
        label: t('apps.browser.moveTabToNewWindow'),
        icon: 'i-lucide-external-link',
        onSelect: () => browser.detachTabToNewWindow(props.windowId, tab.id)
      },
      ...moveTargets
    ],
    [
      {
        label: t('apps.browser.reopenClosedTab'),
        icon: 'i-lucide-undo-2',
        disabled: browser.closedTabs.length === 0,
        onSelect: () => emit('reopenClosed')
      },
      {
        label: t('apps.browser.closeTab'),
        icon: 'i-lucide-x',
        color: 'error' as const,
        onSelect: () => emit('close', tab.id)
      }
    ]
  ]
}

function onDragStart(index: number, e: DragEvent): void {
  draggedIndex.value = index
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(index))
  }
}

function onDrop(targetIndex: number): void {
  if (draggedIndex.value !== null && draggedIndex.value !== targetIndex) {
    browser.reorderTabs(props.windowId, draggedIndex.value, targetIndex)
  }
  draggedIndex.value = null
}
</script>

<template>
  <div class="tab-bar">
    <!-- 狭幅・モバイル時のタブ一覧ボタン（全タブ操作をボトムシート／ドロワーで提供） -->
    <UButton
      size="xs"
      variant="soft"
      color="neutral"
      icon="i-lucide-layers"
      class="compact-tabs-trigger"
      :label="String(tabs.length)"
      :aria-label="t('apps.browser.tabList')"
      @click="showTabSheet = !showTabSheet"
    />

    <!-- デスクトップ／通常幅のタブストリップ -->
    <div
      class="tabs-scroll"
      role="tablist"
    >
      <UContextMenu
        v-for="(tab, index) in tabs"
        :key="tab.id"
        :items="tabContextItems(tab, index)"
      >
        <div
          role="tab"
          tabindex="0"
          draggable="true"
          :aria-selected="tab.id === activeTabId"
          :class="['tab-btn', {
            'tab-btn-active': tab.id === activeTabId,
            'tab-btn-pinned': tab.pinned,
            'tab-btn-suspended': tab.suspended || tab.lazy
          }]"
          @click="emit('select', tab.id)"
          @keydown.enter.prevent="emit('select', tab.id)"
          @keydown.space.prevent="emit('select', tab.id)"
          @dragstart="onDragStart(index, $event)"
          @dragover.prevent
          @drop.prevent="onDrop(index)"
          @dragend="draggedIndex = null"
        >
          <UIcon
            v-if="tab.isLoading && !tab.suspended && !tab.lazy"
            name="i-lucide-loader-circle"
            class="tab-icon tab-loading-icon"
          />
          <UIcon
            v-else
            :name="tabIcon(tab)"
            class="tab-icon"
          />
          <UIcon
            v-if="tab.pinned"
            name="i-lucide-pin"
            class="size-3 shrink-0 text-primary"
          />
          <span
            v-if="!tab.pinned"
            class="tab-title"
          >{{ tabDisplayTitle(tab) }}</span>
          <span
            v-if="tab.pendingReload"
            class="pending-dot"
            :title="t('apps.browser.liveReloadPending')"
          />
          <button
            v-if="!tab.pinned"
            type="button"
            class="tab-close"
            :aria-label="t('apps.browser.closeTab')"
            @click.stop="emit('close', tab.id)"
          >
            <UIcon name="i-lucide-x" />
          </button>
        </div>
      </UContextMenu>
    </div>

    <div class="tab-bar-controls">
      <UTooltip
        v-if="browser.closedTabs.length > 0"
        :text="t('apps.browser.reopenClosedTab')"
      >
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-undo-2"
          :aria-label="t('apps.browser.reopenClosedTab')"
          @click="emit('reopenClosed')"
        />
      </UTooltip>
      <UTooltip :text="t('apps.browser.newTab')">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-plus"
          :aria-label="t('apps.browser.newTab')"
          @click="emit('add')"
        />
      </UTooltip>
    </div>

    <!-- 狭幅・モバイル向けタブ一覧シート（並べ替え・固定・複製・休止・ウィンドウ移動すべて操作可能） -->
    <div
      v-if="showTabSheet"
      class="tab-sheet-backdrop"
      @click.self="showTabSheet = false"
    >
      <div class="tab-sheet">
        <div class="tab-sheet-header">
          <strong>{{ t('apps.browser.tabList') }} ({{ tabs.length }})</strong>
          <div class="flex items-center gap-1">
            <UButton
              v-if="browser.closedTabs.length > 0"
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-undo-2"
              :label="t('apps.browser.reopenClosedTab')"
              @click="emit('reopenClosed'); showTabSheet = false"
            />
            <UButton
              size="xs"
              variant="soft"
              icon="i-lucide-plus"
              :label="t('apps.browser.newTab')"
              @click="emit('add'); showTabSheet = false"
            />
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-x"
              @click="showTabSheet = false"
            />
          </div>
        </div>
        <div class="tab-sheet-list">
          <div
            v-for="(tab, index) in tabs"
            :key="tab.id"
            :class="['sheet-tab-row', { 'is-active': tab.id === activeTabId }]"
          >
            <button
              type="button"
              class="sheet-tab-main"
              @click="emit('select', tab.id); showTabSheet = false"
            >
              <UIcon
                :name="tabIcon(tab)"
                class="size-4 shrink-0"
              />
              <span class="truncate">{{ tabDisplayTitle(tab) }}</span>
              <UBadge
                v-if="tab.pinned"
                size="xs"
                variant="subtle"
              >
                PIN
              </UBadge>
              <UBadge
                v-if="tab.suspended || tab.lazy"
                size="xs"
                color="neutral"
                variant="subtle"
              >
                ZZZ
              </UBadge>
            </button>
            <UDropdownMenu :items="tabContextItems(tab, index)">
              <UButton
                size="xs"
                variant="ghost"
                color="neutral"
                icon="i-lucide-ellipsis-vertical"
                :aria-label="t('apps.browser.openFileMenu')"
              />
            </UDropdownMenu>
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-x"
              :aria-label="t('apps.browser.closeTab')"
              @click="emit('close', tab.id)"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.tab-bar {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  background: var(--ui-bg);
  border-bottom: 1px solid var(--ui-border);
  flex-shrink: 0;
  min-height: 2.125rem;
  padding: 0 0.25rem;
  position: relative;
}

.compact-tabs-trigger {
  display: none;
  flex-shrink: 0;
}

.tabs-scroll {
  display: flex;
  flex: 1 1 0%;
  overflow-x: auto;
  overflow-y: hidden;
  min-width: 0;
  scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 0.3125rem;
  padding: 0.3125rem 0.625rem;
  border-right: 1px solid var(--ui-border);
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  font-size: 0.75rem;
  white-space: nowrap;
  min-width: 6.5rem;
  max-width: 12rem;
  flex-shrink: 0;
  transition: background 0.12s;

  &:hover { background: var(--ui-bg-elevated); }
  &.tab-btn-active {
    background: var(--ui-bg-elevated);
    color: var(--ui-text);
    font-weight: 500;
  }
  &.tab-btn-pinned {
    min-width: 2.5rem;
    max-width: 3rem;
    justify-content: center;
    padding-inline: 0.375rem;
  }
  &.tab-btn-suspended {
    opacity: 0.72;
  }
}

.tab-icon {
  flex-shrink: 0;
  font-size: 0.75rem;
}

.tab-loading-icon {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.tab-title {
  flex: 1 1 0%;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}

.pending-dot {
  width: 0.375rem;
  height: 0.375rem;
  border-radius: 9999px;
  background: var(--ui-primary);
  flex-shrink: 0;
}

.tab-close {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1rem;
  height: 1rem;
  border: none;
  background: transparent;
  border-radius: 0.25rem;
  cursor: pointer;
  color: inherit;
  opacity: 0.65;
  padding: 0;

  &:hover { opacity: 1; background: var(--ui-bg-accented); }
}

.tab-bar-controls {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  flex-shrink: 0;
}

@container browser (max-width: 480px) {
  .compact-tabs-trigger {
    display: inline-flex;
  }
  .tab-btn {
    min-width: 4.5rem;
    max-width: 8rem;
  }
}

.tab-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgba(0, 0, 0, 0.35);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.tab-sheet {
  width: 100%;
  max-height: 75%;
  background: var(--ui-bg-elevated);
  border-top: 1px solid var(--ui-border);
  border-radius: 0.75rem 0.75rem 0 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tab-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.625rem 0.75rem;
  border-bottom: 1px solid var(--ui-border);
  font-size: 0.8125rem;
}

.tab-sheet-list {
  overflow-y: auto;
  padding: 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.sheet-tab-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.375rem;
  border-radius: 0.5rem;
  border: 1px solid var(--ui-border);
  background: var(--ui-bg);

  &.is-active {
    border-color: var(--ui-primary);
  }
}

.sheet-tab-main {
  flex: 1 1 0%;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: transparent;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 0.8125rem;
  text-align: left;
  padding: 0.25rem;
}
</style>
