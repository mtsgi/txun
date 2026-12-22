import { registerStorageStopHook, resetStorageScope } from '#layers/txunos-core/app/utils/app-reset'

// #region dynamic-app-registration
/** Core の汎用動的アプリ登録とタスクバーピン留め（Browser 非依存）。 */
export function registerCustomDynamicApp(scopeKey: string) {
  const desktop = useDesktopStore()

  const stopHookDispose = registerStorageStopHook(async (scopeId) => {
    if (scopeId !== scopeKey) return true
    // 共有スコープ削除前に独自の進行中セッションを安全に停止
    return true
  })

  desktop.registerApp({
    id: 'dynamic:sample-tool',
    origin: 'dynamic',
    appType: 'web-app',
    name: 'Sample Tool',
    nameKey: '',
    icon: 'i-lucide-app-window',
    themeColor: '#0ea5e9',
    component: 'AppsSampleTool',
    defaultWidth: 840,
    defaultHeight: 600,
    multiInstance: true,
    category: 'utility',
    storage: {
      storageKey: scopeKey,
      shared: true,
      canClearData: true,
      canDeleteDataOnUnregister: true,
      clearData: targetDesktop => resetStorageScope(targetDesktop, scopeKey, ['dynamic:sample-tool']),
      unregister: async ({ deleteSiteData }) => {
        if (deleteSiteData) {
          const cleared = await resetStorageScope(desktop, scopeKey, ['dynamic:sample-tool'])
          if (!cleared) return false
        }
        desktop.unregisterApp('dynamic:sample-tool')
        stopHookDispose()
        return true
      }
    }
  }, { replace: true })

  desktop.pinAppToTaskbar('dynamic:sample-tool')
}
// #endregion dynamic-app-registration
