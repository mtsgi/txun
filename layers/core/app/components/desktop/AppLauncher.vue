<script setup lang="ts">
import { useDesktopStore } from '../../stores/desktop'
import type { AppMeta, TaskbarPosition } from '../../stores/desktop'
import type { CSSProperties } from 'vue'

const props = defineProps<{
  /** モバイルモードかどうか（true: 全画面, false: パネル） */
  isMobile: boolean
  /** 画面幅（px） */
  screenWidth: number
  /** タスクバーの表示位置 */
  taskbarPosition: TaskbarPosition
  /** タスクバーのサイズ（px） */
  taskbarSizePx: number
}>()

const store = useDesktopStore()
const { closeLauncher, searchQuery } = useLauncher()
const { t, te } = useI18n()

const searchInputRef = ref<{ input: HTMLInputElement } | null>(null)

function appLabel(app: AppMeta): string {
  return app.nameKey && te(app.nameKey) ? t(app.nameKey) : app.name
}

/** 検索クエリでフィルタリングされたアプリ一覧 */
const filteredApps = computed<AppMeta[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return store.apps
  return store.apps.filter(app =>
    app.name.toLowerCase().includes(q) || appLabel(app).toLowerCase().includes(q)
  )
})

/** フォルダー未所属のアプリ一覧 */
const unfolderedApps = computed<AppMeta[]>(() => {
  const assignedIds = new Set(
    store.launcherFolders.flatMap(f => f.appIds)
  )
  return store.apps.filter(app => !assignedIds.has(app.id))
})

/** IDごとのアプリマップ (検索高速化) */
const appMap = computed(() => {
  const map = new Map<string, AppMeta>()
  for (const app of store.apps) {
    map.set(app.id, app)
  }
  return map
})

/** フォルダーごとの解決済みアプリ一覧 */
const resolvedFolders = computed(() =>
  store.launcherFolders.map(folder => ({
    folder,
    apps: folder.appIds
      .map(id => appMap.value.get(id))
      .filter((a): a is AppMeta => a !== undefined)
  }))
)

/** フォルダーごとのアプリIDのSet */
const folderAppSets = computed(() => {
  const map = new Map<string, Set<string>>()
  for (const f of store.launcherFolders) {
    map.set(f.id, new Set(f.appIds))
  }
  return map
})

/** アプリのコンテキストメニュー項目を生成する */
function getAppContextItems(app: AppMeta, folderId?: string) {
  const isPinned = store.pinnedAppIds.includes(app.id)
  const folderItems = store.launcherFolders.map(f => ({
    label: f.name,
    icon: 'i-lucide-folder',
    disabled: folderAppSets.value.get(f.id)?.has(app.id) ?? false,
    onSelect: () => store.addAppToFolder(f.id, app.id)
  }))

  const baseItems = [
    {
      label: t('core.desktop.launcher.open'),
      icon: 'i-lucide-external-link',
      onSelect: () => handleAppOpen(app)
    },
    {
      label: t(isPinned ? 'core.desktop.launcher.unpin_from_taskbar' : 'core.desktop.launcher.pin_to_taskbar'),
      icon: isPinned ? 'i-lucide-pin-off' : 'i-lucide-pin',
      onSelect: () => isPinned ? store.unpinAppFromTaskbar(app.id) : store.pinAppToTaskbar(app.id)
    }
  ]

  const folderActions = [
    ...(folderItems.length > 0
      ? [{ label: t('core.desktop.launcher.add_to_folder'), icon: 'i-lucide-folder-plus', children: folderItems }]
      : []),
    {
      label: t('core.desktop.launcher.new_folder'),
      icon: 'i-lucide-folder-plus',
      onSelect: () => {
        store.createLauncherFolder(t('core.desktop.launcher.new_folder'))
        const newFolder = store.launcherFolders[store.launcherFolders.length - 1]
        if (newFolder) store.addAppToFolder(newFolder.id, app.id)
      }
    },
    ...(folderId
      ? [{
          label: t('core.desktop.launcher.remove_from_folder'),
          icon: 'i-lucide-folder-minus',
          onSelect: () => store.removeAppFromFolder(folderId, app.id)
        }]
      : [])
  ]

  return [baseItems, folderActions]
}

/** アプリアイコンの背景色スタイルを返す（themeColor または color を使用） */
function getAppIconStyle(app: AppMeta): Record<string, string> {
  if (app.themeColor) {
    return {
      background: app.themeColor,
      borderColor: app.themeColor,
      color: 'white'
    }
  }
  if (!app.color) return {}
  return {
    background: `var(--color-${app.color}-500)`,
    borderColor: `var(--color-${app.color}-600)`,
    color: 'white'
  }
}

/** アプリを開いてランチャーを閉じる */
function handleAppOpen(app: AppMeta): void {
  store.openWindow(app)
  closeLauncher()
}

/** オーバーレイクリックでランチャーを閉じる（SP 時） */
function onOverlayClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) {
    closeLauncher()
  }
}

/** ランチャーのインラインスタイル（PC: パネル配置 / SP: タスクバー位置・サイズに応じたパディング） */
const launcherRootStyle = computed<CSSProperties>(() => {
  if (!props.isMobile) {
    const offset = `${props.taskbarSizePx + 4}px`
    switch (props.taskbarPosition) {
      case 'top': return { top: offset, left: '0' }
      case 'left': return { left: offset, top: '0' }
      case 'right': return { right: offset, top: '0' }
      default: return { bottom: offset, left: '0' }
    }
  }

  // モバイル（SP）全画面・ボトムシートモード時: タスクバーと重ならないよう余白を確保
  const size = `${props.taskbarSizePx}px`
  switch (props.taskbarPosition) {
    case 'top':
      return { paddingTop: size }
    case 'left':
      return { paddingLeft: size }
    case 'right':
      return { paddingRight: size }
    default:
      return { paddingBottom: size }
  }
})

// ランチャーが開いたら検索欄にフォーカス
onMounted(() => {
  nextTick(() => searchInputRef.value?.input?.focus())
})
</script>

<template>
  <div
    :class="['launcher-root', props.isMobile ? 'launcher-fullscreen' : 'launcher-panel']"
    :style="launcherRootStyle"
    @click="props.isMobile ? onOverlayClick($event) : undefined"
  >
    <div
      :class="['launcher-content', props.isMobile ? 'launcher-content-fullscreen' : 'launcher-content-panel']"
      @click.stop
    >
      <!-- 検索バー -->
      <div class="launcher-search">
        <UInput
          ref="searchInputRef"
          v-model="searchQuery"
          :placeholder="$t('core.desktop.launcher.search_placeholder')"
          icon="i-lucide-search"
          size="md"
          class="search-input"
          @keydown.escape.prevent="closeLauncher"
        />
      </div>

      <!-- スクロール可能なコンテンツ領域 -->
      <div class="launcher-body">
        <!-- 検索中: フラットにフィルタリング表示 -->
        <template v-if="searchQuery.trim()">
          <div class="apps-grid">
            <UContextMenu
              v-for="app in filteredApps"
              :key="app.id"
              :items="getAppContextItems(app)"
            >
              <button
                type="button"
                class="app-btn"
                @click="handleAppOpen(app)"
              >
                <div
                  class="app-icon-wrap"
                  :style="getAppIconStyle(app)"
                >
                  <img
                    v-if="app.iconUrl"
                    :src="app.iconUrl"
                    :alt="appLabel(app)"
                    class="app-icon size-7 rounded object-cover"
                  >
                  <UIcon
                    v-else
                    :name="app.icon"
                    class="app-icon"
                  />
                </div>
                <span class="app-name">{{ appLabel(app) }}</span>
              </button>
            </UContextMenu>
          </div>
          <p
            v-if="filteredApps.length === 0"
            class="no-results"
          >
            {{ searchQuery.trim() }}
          </p>
        </template>

        <!-- 通常表示: フォルダー + 未所属アプリ -->
        <template v-else>
          <!-- フォルダー一覧 -->
          <div
            v-if="resolvedFolders.length > 0"
            class="folder-list"
          >
            <DesktopLauncherFolder
              v-for="{ folder, apps } in resolvedFolders"
              :key="folder.id"
              :folder="folder"
              :apps="apps"
              @app-select="handleAppOpen"
            />
          </div>

          <!-- 未所属アプリ -->
          <div
            v-if="unfolderedApps.length > 0"
            class="apps-section"
          >
            <p
              v-if="resolvedFolders.length > 0"
              class="section-label"
            >
              {{ $t('core.desktop.launcher.all_apps') }}
            </p>
            <div class="apps-grid">
              <UContextMenu
                v-for="app in unfolderedApps"
                :key="app.id"
                :items="getAppContextItems(app)"
              >
                <button
                  type="button"
                  class="app-btn"
                  @click="handleAppOpen(app)"
                >
                  <div
                    class="app-icon-wrap"
                    :style="getAppIconStyle(app)"
                  >
                    <img
                      v-if="app.iconUrl"
                      :src="app.iconUrl"
                      :alt="appLabel(app)"
                      class="app-icon size-7 rounded object-cover"
                    >
                    <UIcon
                      v-else
                      :name="app.icon"
                      class="app-icon"
                    />
                  </div>
                  <span class="app-name">{{ appLabel(app) }}</span>
                </button>
              </UContextMenu>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
// ---- PC: パネルモード ----
.launcher-panel {
  position: absolute;
  z-index: 900;
  padding: 0.25rem;
}

.launcher-content-panel {
  width: 320px;
  max-height: calc(100vh - 64px);
  border-radius: var(--desktop-radius);
  border: 1px solid var(--ui-border);
  background: color-mix(in srgb, var(--ui-bg-elevated) var(--desktop-bg-opacity), transparent);
  backdrop-filter: blur(var(--desktop-blur));
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.24);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

// ---- SP: 全画面モード ----
.launcher-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 900;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(var(--desktop-blur));
  display: flex;
  align-items: flex-end;
}

.launcher-content-fullscreen {
  width: 100%;
  max-height: 85vh;
  border-radius: calc(var(--desktop-radius) + 0.5rem) calc(var(--desktop-radius) + 0.5rem) 0 0;
  border-top: 1px solid var(--ui-border);
  border-inline: 1px solid var(--ui-border);
  background: color-mix(in srgb, var(--ui-bg-elevated) var(--desktop-bg-opacity), transparent);
  box-shadow: 0 -8px 32px rgba(0, 0, 0, 0.24);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

// ---- 共通 ----
.launcher-search {
  padding: 0.75rem 0.75rem 0.5rem;
  flex-shrink: 0;

  .search-input {
    width: 100%;
  }
}

.launcher-body {
  flex: 1 1 0%;
  overflow-y: auto;
  padding: 0.25rem 0.5rem 0.75rem;
  overscroll-behavior: contain;
}

.folder-list {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin-bottom: 0.5rem;
}

// .apps-section has no extra styles

.section-label {
  font-size: 0.6875rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ui-text-muted);
  padding: 0.25rem 0.375rem 0.375rem;
}

.apps-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.25rem;

  // グリッドアイテムが長いテキストで列幅を拡げないよう min-width を抑制
  > * {
    min-width: 0;
    overflow: hidden;
  }
}

.app-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.375rem;
  padding: 0.5rem 0.25rem;
  border-radius: var(--ui-radius);
  background: transparent;
  border: none;
  cursor: pointer;
  color: inherit;
  width: 100%;
  transition: background 0.15s;

  &:hover {
    background: color-mix(in srgb, var(--ui-primary) 12%, transparent);
  }

  &:active {
    background: color-mix(in srgb, var(--ui-primary) 20%, transparent);
  }
}

.app-icon-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: var(--ui-radius);
  background: var(--ui-bg-elevated);
  border: 1px solid var(--ui-border);
}

.app-icon {
  font-size: 1.25rem;
}

.app-name {
  font-size: 0.625rem;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
  line-height: 1.2;
}

.no-results {
  text-align: center;
  color: var(--ui-text-muted);
  font-size: 0.8125rem;
  padding: 2rem 0;

  &::before {
    content: '"';
  }
  &::after {
    content: '" に一致するアプリはありません';
  }
}
</style>
