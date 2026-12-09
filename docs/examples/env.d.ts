import type { Ref } from 'vue'

declare global {
  type WindowState = import('../../layers/core/app/stores/desktop').WindowState
  const defineNuxtPlugin: <T extends () => void | Promise<void>>(plugin: T) => T
  const useDesktopStore: typeof import('../../layers/core/app/stores/desktop').useDesktopStore
  const useFileSystem: typeof import('../../layers/core/app/composables/useFileSystem').useFileSystem
  const useFileDialog: typeof import('../../layers/core/app/composables/useFileDialog').useFileDialog
  const useWindowDialog: typeof import('../../layers/core/app/composables/useWindowDialog').useWindowDialog
  const useDesktopNotification: typeof import('../../layers/core/app/composables/useDesktopNotification').useDesktopNotification
  const useClipboard: typeof import('../../layers/core/app/composables/useClipboard').useClipboard
  const useDesktopStorage: typeof import('../../layers/core/app/composables/useDesktopStorage').useDesktopStorage
  const useIntent: typeof import('../../layers/core/app/composables/useIntent').useIntent
  const useAppIntent: typeof import('../../layers/core/app/composables/useAppIntent').useAppIntent
  const useWindowManager: typeof import('../../layers/core/app/composables/useWindowManager').useWindowManager
  const useI18n: () => {
    t: (key: string, params?: Record<string, unknown>) => string
    te: (key: string) => boolean
    locale: Ref<'ja' | 'en'>
    setLocale: (loc: 'ja' | 'en') => Promise<void>
  }
  const useToast: () => {
    add: (opts: { title: string, description?: string, color?: string, icon?: string }) => void
  }
  const useColorMode: () => {
    value: string
    preference: string
  }
  const useState: <T>(key: string, init?: () => T) => Ref<T>
  const computed: typeof import('vue').computed
  const ref: typeof import('vue').ref
  const onMounted: typeof import('vue').onMounted
  const onUnmounted: typeof import('vue').onUnmounted
  const watch: typeof import('vue').watch
  const readonly: typeof import('vue').readonly
}
export {}
