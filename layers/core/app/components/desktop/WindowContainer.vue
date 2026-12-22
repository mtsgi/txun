<script setup lang="ts">
import { resolveComponent } from 'vue'
import { useDesktopStore } from '../../stores/desktop'
import type { WindowState } from '../../stores/desktop'
import type { TaskbarInsets } from '../../utils/window-manager'

const props = defineProps<{
  screenWidth: number
  screenHeight: number
  taskbarHeight?: number
  taskbarInsets?: TaskbarInsets
  isMobile: boolean
}>()

const store = useDesktopStore()
const dialogs = useWindowDialogStore()
// 非表示のウィンドウでもダイアログホスト・Intent 受信アプリ・動的 Web アプリを保持する。
const retained = computed(() => new Set(store.apps.filter(app => app.intents?.length || app.origin === 'dynamic').map(app => app.id)))

const transitionName = ref('window')
watch(() => store.activeVirtualDesktopId, async () => {
  transitionName.value = store.slideDirection === 'none' ? 'vdesktop-fade' : 'vdesktop-slide-' + store.slideDirection
  await nextTick()
  transitionName.value = 'window'
})

function isVisible(window: WindowState): boolean {
  return window.virtualDesktopId === store.activeVirtualDesktopId && !window.isMinimized
}

/** Map AppMeta.component name → resolved Vue component (or fallback div) */
function getAppComponent(win: WindowState) {
  const appMeta = store.apps.find(a => a.id === win.appId)
  if (!appMeta) return 'div'
  return resolveComponent(appMeta.component)
}
</script>

<template>
  <div class="window-container">
    <TransitionGroup
      :name="transitionName"
      tag="div"
      class="vdesktop-window-layer window-layer"
    >
      <DesktopAppWindow
        v-for="win in store.windows"
        v-show="isVisible(win)"
        :key="win.id"
        class="window-pointer"
        :inert="!isVisible(win)"
        :window="win"
        :screen-width="screenWidth"
        :screen-height="screenHeight"
        :taskbar-height="taskbarHeight"
        :taskbar-insets="taskbarInsets"
        :is-mobile="props.isMobile"
      >
        <component
          :is="getAppComponent(win)"
          v-if="isVisible(win) || retained.has(win.appId) || store.hasCloseGuard(win.id) || dialogs.activeFor(win.id)"
          :window-id="win.id"
        />
      </DesktopAppWindow>
    </TransitionGroup>
  </div>
</template>

<style lang="scss" scoped>
.window-container {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.vdesktop-window-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  width: 100%;
  height: 100%;
}

.window-layer {
  pointer-events: none;
  width: 100%;
  height: 100%;
}

:deep(.window-pointer) {
  pointer-events: auto;
}
</style>
