<script setup lang="ts">
import { useDesktopStore } from '../../../../core/app/stores/desktop'

const props = defineProps<{ windowId: string }>()

const { t } = useI18n()
const store = useDesktopStore()
const currentWindow = computed(() => store.getWindowById(props.windowId))

/** コンテナ幅に応じてモバイルレイアウトかどうかを判定する */
const containerRef = ref<HTMLElement | null>(null)
const containerWidth = ref(480)

onMounted(() => {
  if (!containerRef.value) return
  containerWidth.value = containerRef.value.clientWidth
  const ro = new ResizeObserver((entries) => {
    const entry = entries[0]
    if (entry) containerWidth.value = entry.contentRect.width
  })
  ro.observe(containerRef.value)
  onUnmounted(() => ro.disconnect())
})

const isMobile = computed(() => containerWidth.value < 480)

/** 選択中タブ */
const activeTab = ref('appearance')

/** モバイル時の選択セクション（null = リスト表示） */
const activeSection = ref<string | null>(null)

const fs = useFileSystem()
const dialog = useWindowDialog(props.windowId)
useAppIntent(props.windowId, async ({ action, items }, signal) => {
  const item = items[0]
  if (action !== 'wallpaper' || item?.kind !== 'file') return
  activeTab.value = activeSection.value = 'wallpaper'
  if (!(await dialog.confirm({ title: t('apps.settings.wallpaper'), description: item.ref.path }))) return
  const file = await fs.readFileBlob(item.ref)
  if (!file.type.startsWith('image/')) throw new Error('Unsupported image')
  const reader = new FileReader()
  reader.onload = () => {
    if (!signal.aborted && typeof reader.result === 'string') store.setWallpaper(reader.result)
  }
  reader.readAsDataURL(file)
})

const tabs = computed(() => [
  { label: t('apps.settings.appearance'), icon: 'i-lucide-palette', value: 'appearance', slot: 'appearance' },
  { label: t('apps.settings.wallpaper'), icon: 'i-lucide-image', value: 'wallpaper', slot: 'wallpaper' },
  { label: t('apps.settings.font'), icon: 'i-lucide-type', value: 'font', slot: 'font' },
  { label: t('apps.settings.languageAndTime'), icon: 'i-lucide-globe', value: 'language', slot: 'language' },
  { label: t('apps.settings.taskbar'), icon: 'i-lucide-panel-bottom', value: 'taskbar', slot: 'taskbar' },
  { label: t('apps.settings.shortcuts'), icon: 'i-lucide-keyboard', value: 'shortcuts', slot: 'shortcuts' },
  { label: t('apps.settings.applications'), icon: 'i-lucide-file-cog', value: 'default-apps', slot: 'default-apps' },
  { label: t('apps.settings.filesystem'), icon: 'i-lucide-folder-tree', value: 'filesystem', slot: 'filesystem' },
  { label: t('apps.settings.device'), icon: 'i-lucide-cpu', value: 'device', slot: 'device' },
  { label: t('apps.settings.about'), icon: 'i-lucide-info', value: 'about', slot: 'about' }
])

watch(
  () => currentWindow.value?.args?.tab as string | undefined,
  (tab) => {
    if (tab) {
      const matched = tabs.value.find(t => t.value === tab || t.slot === tab)
      if (matched) {
        activeTab.value = matched.value
        activeSection.value = matched.value
      }
    }
  },
  { immediate: true }
)
</script>

<template>
  <div
    ref="containerRef"
    class="settings-app"
  >
    <!-- PC: UTabs 縦型 2カラム -->
    <UTabs
      v-if="!isMobile"
      v-model="activeTab"
      orientation="vertical"
      :items="tabs"
      :ui="{
        root: 'h-full items-stretch',
        list: 'border-r border-(--ui-border) w-40 justify-start',
        content: 'flex-1 overflow-y-auto'
      }"
    >
      <template #appearance>
        <SettingsAppearance />
      </template>
      <template #wallpaper>
        <SettingsWallpaper :window-id="props.windowId" />
      </template>
      <template #font>
        <SettingsFont />
      </template>
      <template #language>
        <SettingsLanguage />
      </template>
      <template #taskbar>
        <SettingsTaskbar />
      </template>
      <template #shortcuts>
        <SettingsShortcuts />
      </template>
      <template #default-apps>
        <SettingsApps
          :defaults="currentWindow?.args?.tab === 'default-apps'"
          :window-id="props.windowId"
        />
      </template>
      <template #filesystem>
        <SettingsFileSystem :window-id="props.windowId" />
      </template>
      <template #device>
        <SettingsDevice />
      </template>
      <template #about>
        <SettingsAbout />
      </template>
    </UTabs>

    <!-- SP: iOS スタイル階層ナビ -->
    <template v-else>
      <!-- セクション一覧 -->
      <Transition name="section-slide">
        <div
          v-if="activeSection === null"
          class="mobile-list"
        >
          <button
            v-for="tab in tabs"
            :key="tab.slot"
            class="mobile-list-item"
            @click="activeSection = tab.slot"
          >
            <UIcon
              :name="tab.icon"
              class="list-icon"
            />
            <span>{{ tab.label }}</span>
            <UIcon
              name="i-lucide-chevron-right"
              class="list-chevron"
            />
          </button>
        </div>
      </Transition>

      <!-- セクション詳細 -->
      <Transition name="section-slide">
        <div
          v-if="activeSection !== null"
          class="mobile-detail"
        >
          <div class="mobile-detail-header">
            <UButton
              icon="i-lucide-arrow-left"
              variant="ghost"
              color="neutral"
              size="sm"
              @click="activeSection = null"
            />
            <span class="detail-title">{{ tabs.find((t) => t.slot === activeSection)?.label }}</span>
          </div>
          <div class="mobile-detail-content">
            <SettingsAppearance v-if="activeSection === 'appearance'" />
            <SettingsWallpaper
              v-else-if="activeSection === 'wallpaper'"
              :window-id="props.windowId"
            />
            <SettingsFont v-else-if="activeSection === 'font'" />
            <SettingsLanguage v-else-if="activeSection === 'language'" />
            <SettingsTaskbar v-else-if="activeSection === 'taskbar'" />
            <SettingsShortcuts v-else-if="activeSection === 'shortcuts'" />
            <SettingsApps
              v-else-if="activeSection === 'default-apps'"
              :defaults="currentWindow?.args?.tab === 'default-apps'"
              :window-id="props.windowId"
            />
            <SettingsFileSystem
              v-else-if="activeSection === 'filesystem'"
              :window-id="props.windowId"
            />
            <SettingsDevice v-else-if="activeSection === 'device'" />
            <SettingsAbout v-else-if="activeSection === 'about'" />
          </div>
        </div>
      </Transition>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.settings-app {
  height: 100%;
  overflow: hidden;
}

// SP: セクションリスト
.mobile-list {
  display: flex;
  flex-direction: column;
}

.mobile-list-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.875rem 1rem;
  border: none;
  background: none;
  border-bottom: 1px solid var(--ui-border);
  cursor: pointer;
  color: inherit;
  text-align: left;
  font-size: 0.9375rem;
  transition: background-color 0.1s;

  &:hover {
    background: var(--ui-bg-elevated);
  }

  .list-icon {
    font-size: 1.125rem;
    color: var(--ui-primary);
  }

  .list-chevron {
    margin-left: auto;
    font-size: 1rem;
    color: var(--ui-text-muted);
  }
}

// SP: 詳細ビュー
.mobile-detail {
  display: flex;
  flex-direction: column;
  height: 100%;

  .mobile-detail-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-bg-elevated);

    .detail-title {
      font-size: 0.9375rem;
      font-weight: 600;
    }
  }

  .mobile-detail-content {
    flex: 1;
    overflow-y: auto;
  }
}

// SP スライドアニメーション
.section-slide-enter-active,
.section-slide-leave-active {
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
  position: absolute;
  width: 100%;
}

.section-slide-enter-from {
  opacity: 0;
  transform: translateX(24px);
}

.section-slide-leave-to {
  opacity: 0;
  transform: translateX(-24px);
}
</style>
