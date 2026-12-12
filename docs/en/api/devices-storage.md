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

<a id="hardware-devices"></a>
## Hardware Devices, Camera & PWA APIs

- `useDeviceStore()` tracks connected Web Bluetooth, WebHID, Web Serial, and Gamepad API devices.
- `useCameraStore()` manages MediaDevices enumeration, camera streams, and ImageCapture controls.
- `usePwaInstall()` exposes PWA installability and standalone mode state.

<a id="shared-previews"></a>
## useThumbnail

For ownership and cancellation in external layers see the [Gallery guide](../guide/gallery.md#contract).

```ts sample="shared-preview"
import type { FileSystemEntry } from '#layers/txunos-core/app/utils/filesystem-types'

export function usePreviewExample() {
  const service = useThumbnail()
  const controller = new AbortController()
  onScopeDispose(() => controller.abort())

  async function inspect(entry: FileSystemEntry) {
    const state = useAppStorage('example', 'cache')
    const preview = await service.request(entry, controller.signal, 2)
    if (!preview || controller.signal.aborted) return
    const { width, height } = preview
    await state.saveState('dimensions', { width, height })
    return preview.blob
  }

  return { inspect }
}
```
