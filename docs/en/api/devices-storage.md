---
id: api/devices-storage
title: Devices & State Persistence
description: API reference for IndexedDB state persistence (useAppStorage), hardware device stores (Bluetooth/HID/Serial/Gamepad/Camera), and PWA install helpers.
section: api
order: 7
apiGroup: devices-storage
keywords:
  - useAppStorage
  - IndexedDB
  - useDeviceStore
  - useCameraStore
  - usePwaInstall
---

<a id="desktop-storage"></a>
## IndexedDB Persistence (`useAppStorage`)

Persist app preferences and lightweight state with `useAppStorage('my-app')` (`saveState`, `loadState<T>`, `deleteState`). Reactive Vue proxies are safely JSON-normalized before writing to IndexedDB. See the [State Persistence Cookbook](../cookbook/state-persistence.md#storage-composable) for a verified pattern.

Settings first blocks new launches of the target app across all tabs. During preparation, a tab closing existing windows may still persist that app’s state. Await required checkpoints inside the close guard. Cancellation, a failed save or a veto stops deletion. Files already saved on drives are retained.

After all tabs confirm closure, app writes are blocked. The namespace lock and IndexedDB transaction coordinate clearing and advancing the generation. Late writes from old handles reject with AbortError. Keep the handle acquired before starting work and never replay old results with a new handle. Reset runtime state in onStorageClear. If the initiating tab exits, peers check the committed generation after lock release before re-enabling launches. Low-level clear() clears only its area and does not run guards.

For storage scopes shared across multiple apps (such as Browser and standalone Web Apps), use `resetStorageScope(desktop, scopeId, relatedAppIds)` together with `registerStorageStopHook(hook)` to stop related windows and runtime sessions across tabs before clearing. See [Web App Registration and Execution](../guide/web-apps.md#permissions-and-shared-storage).

<a id="hardware-devices"></a>
## Hardware Devices, Camera & PWA APIs

- `useDeviceStore()` tracks connected Web Bluetooth, WebHID, Web Serial, and Gamepad API devices.
- `useCameraStore()` manages MediaDevices enumeration, camera streams, and ImageCapture controls.
- `usePwaInstall()` exposes PWA installability and standalone mode state.

<a id="shared-previews"></a>
## useThumbnail

For ownership and cancellation in external layers see the [Gallery guide](../guide/gallery.md#contract).

Gallery, Files and the picker share up to three images and one video per shell. The image budget is 160 MiB using file bytes plus six bytes per pixel. Worker limits are 32 MiB, 26 million pixels and 16,384 px per side. Main-thread fallback is serial with 4 MiB and two million pixel limits. Resize hints cannot guarantee browser memory usage. A cancelled decode keeps its reservation until completion or worker termination. Use an icon when timeout, rejection by the budget or corrupt input yields undefined.

```ts sample="shared-preview"
import type { FileSystemEntry } from '#layers/txunos-core/app/utils/filesystem-types'

export function usePreviewExample() {
  const service = useThumbnail()
  let controller = new AbortController()
  const unsubscribe = onStorageClear((id) => {
    if (id !== 'example') return
    controller.abort()
    controller = new AbortController()
  })
  onScopeDispose(() => {
    unsubscribe()
    controller.abort()
  })

  async function inspect(entry: FileSystemEntry) {
    const state = useAppStorage('example', 'cache')
    const { signal } = controller
    const preview = await service.request(entry, signal, 2)
    if (!preview || signal.aborted) return
    const { width, height } = preview
    try {
      await state.saveState('dimensions', { width, height })
      if (!signal.aborted) return preview.blob
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
  }

  return { inspect }
}
```
