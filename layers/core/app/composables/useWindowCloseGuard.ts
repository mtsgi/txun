import { onScopeDispose } from 'vue'
import { useDesktopStore } from '../stores/desktop'
import type { WindowCloseGuard } from '../utils/window-close'

/** Register one close guard for this window for the lifetime of the calling scope. */
export function useWindowCloseGuard(windowId: string, guard: WindowCloseGuard): void {
  const desktop = useDesktopStore()
  onScopeDispose(desktop.registerCloseGuard(windowId, guard))
}
