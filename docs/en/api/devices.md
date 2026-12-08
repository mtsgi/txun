---
title: "Device APIs"
description: "Use device and camera stores with browser capability checks."
order: 160
---

# Device APIs

<a name="devices"></a>

## Device connections

`useDeviceStore` tracks Bluetooth, HID, serial and gamepad state. Pair or connect from user-triggered controls. Services depend on browser support, HTTPS or localhost, and user permission. Use the store's disconnect actions for connected hardware; initialize gamepad listeners for the interaction period and dispose of them afterward.

<a name="camera"></a>

## Camera lifecycle

`useCameraStore` starts a media stream, can mount it on a video element, and stops streaming when finished. `capturePhoto` may return `null`; check for it before handling the result. Release streams on disposal so the browser can stop using the device.

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: devices -->
