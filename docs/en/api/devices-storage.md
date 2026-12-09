---
id: api/devices-storage
title: Devices & State Persistence
description: API reference for IndexedDB state persistence (useDesktopStorage), hardware device stores (Bluetooth/HID/Serial/Gamepad/Camera), and PWA install helpers.
section: api
order: 7
apiGroup: devices-storage
keywords:
  - useDesktopStorage
  - IndexedDB
  - useDeviceStore
  - useCameraStore
  - usePwaInstall
---

<a id="desktop-storage"></a>
## IndexedDB Persistence (`useDesktopStorage`)

Persist app preferences and lightweight state with `useDesktopStorage()` (`saveState`, `loadState<T>`, `deleteState`). Reactive Vue proxies are safely JSON-normalized before writing to IndexedDB. See the [State Persistence Cookbook](../cookbook/state-persistence.md#storage-composable) for a verified pattern.

<a id="hardware-devices"></a>
## Hardware Devices, Camera & PWA APIs

- `useDeviceStore()` tracks connected Web Bluetooth, WebHID, Web Serial, and Gamepad API devices.
- `useCameraStore()` manages MediaDevices enumeration, camera streams, and ImageCapture controls.
- `usePwaInstall()` exposes PWA installability and standalone mode state.
