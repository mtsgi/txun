import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useDeviceStore } from '../../layers/core/app/stores/device'
import type { HIDDevice, HIDDeviceFilter } from '../../layers/core/app/stores/device'

function createMockHidDevice(options: {
  vendorId: number
  productId: number
  productName: string
  opened?: boolean
}): HIDDevice {
  return {
    opened: options.opened ?? false,
    vendorId: options.vendorId,
    productId: options.productId,
    productName: options.productName,
    collections: [],
    open: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    forget: vi.fn().mockResolvedValue(undefined),
    sendReport: vi.fn().mockResolvedValue(undefined),
    sendFeatureReport: vi.fn().mockResolvedValue(undefined),
    receiveFeatureReport: vi.fn().mockResolvedValue(new DataView(new ArrayBuffer(0))),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn().mockReturnValue(true)
  } as unknown as HIDDevice
}

describe('useDeviceStore - WebHID', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('throws an error when WebHID is not supported in navigator', async () => {
    vi.stubGlobal('navigator', {})
    const store = useDeviceStore()

    await expect(store.connectHid()).rejects.toThrow('WebHID is not supported')
    expect(store.hidDevices).toHaveLength(0)
  })

  it('registers requested HID devices and stores their handles', async () => {
    const keyboard = createMockHidDevice({
      vendorId: 0x1234,
      productId: 0x0001,
      productName: 'Mock Keyboard'
    })
    const mouse = createMockHidDevice({
      vendorId: 0x1234,
      productId: 0x0002,
      productName: 'Mock Mouse'
    })
    const requestDevice = vi.fn().mockResolvedValue([keyboard, mouse])
    vi.stubGlobal('navigator', { hid: { requestDevice } })

    const store = useDeviceStore()
    const filters: HIDDeviceFilter[] = [{ vendorId: 0x1234 }]
    await store.connectHid(filters)

    expect(requestDevice).toHaveBeenCalledWith({ filters })
    expect(store.hidDevices).toEqual([
      {
        id: `${0x1234}:${0x0001}:Mock Keyboard`,
        vendorId: 0x1234,
        productId: 0x0001,
        productName: 'Mock Keyboard'
      },
      {
        id: `${0x1234}:${0x0002}:Mock Mouse`,
        vendorId: 0x1234,
        productId: 0x0002,
        productName: 'Mock Mouse'
      }
    ])
    expect(store._hidHandles.get(`${0x1234}:${0x0001}:Mock Keyboard`)).toBe(keyboard)
    expect(store._hidHandles.get(`${0x1234}:${0x0002}:Mock Mouse`)).toBe(mouse)
  })

  it('uses an empty filters array when filters are omitted', async () => {
    const requestDevice = vi.fn().mockResolvedValue([])
    vi.stubGlobal('navigator', { hid: { requestDevice } })

    const store = useDeviceStore()
    await store.connectHid()

    expect(requestDevice).toHaveBeenCalledWith({ filters: [] })
    expect(store.hidDevices).toHaveLength(0)
  })

  it('prevents duplicate registration across multiple connectHid calls', async () => {
    const firstHandle = createMockHidDevice({
      vendorId: 0x1000,
      productId: 0x0010,
      productName: 'Gamepad'
    })
    const duplicateHandle = createMockHidDevice({
      vendorId: 0x1000,
      productId: 0x0010,
      productName: 'Gamepad'
    })
    const newHandle = createMockHidDevice({
      vendorId: 0x2000,
      productId: 0x0020,
      productName: 'Stream Deck'
    })

    const requestDevice = vi.fn()
      .mockResolvedValueOnce([firstHandle])
      .mockResolvedValueOnce([duplicateHandle, newHandle])
    vi.stubGlobal('navigator', { hid: { requestDevice } })

    const store = useDeviceStore()
    await store.connectHid()
    await store.connectHid()

    const existingId = `${0x1000}:${0x0010}:Gamepad`
    const newId = `${0x2000}:${0x0020}:Stream Deck`

    expect(store.hidDevices).toHaveLength(2)
    expect(store.hidDevices.map(d => d.id)).toEqual([existingId, newId])
    expect(store._hidHandles.get(existingId)).toBe(firstHandle)
    expect(store._hidHandles.get(newId)).toBe(newHandle)
  })

  it('prevents duplicate registration within a single requestDevice batch', async () => {
    const firstInstance = createMockHidDevice({
      vendorId: 0x3000,
      productId: 0x0030,
      productName: 'Duplicate Device'
    })
    const secondInstance = createMockHidDevice({
      vendorId: 0x3000,
      productId: 0x0030,
      productName: 'Duplicate Device'
    })
    const distinctDevice = createMockHidDevice({
      vendorId: 0x3000,
      productId: 0x0031,
      productName: 'Distinct Device'
    })

    const requestDevice = vi.fn().mockResolvedValue([
      firstInstance,
      secondInstance,
      distinctDevice
    ])
    vi.stubGlobal('navigator', { hid: { requestDevice } })

    const store = useDeviceStore()
    await store.connectHid()

    const duplicateId = `${0x3000}:${0x0030}:Duplicate Device`
    const distinctId = `${0x3000}:${0x0031}:Distinct Device`

    expect(store.hidDevices).toHaveLength(2)
    expect(store.hidDevices.map(d => d.id)).toEqual([duplicateId, distinctId])
    expect(store._hidHandles.get(duplicateId)).toBe(firstInstance)
    expect(store._hidHandles.get(distinctId)).toBe(distinctDevice)
  })

  it('disconnects an HID device, closes opened handles, and allows re-registration', async () => {
    const openedDevice = createMockHidDevice({
      vendorId: 0x4000,
      productId: 0x0040,
      productName: 'Opened HID',
      opened: true
    })
    const closedDevice = createMockHidDevice({
      vendorId: 0x4000,
      productId: 0x0041,
      productName: 'Closed HID',
      opened: false
    })
    const reconnectedDevice = createMockHidDevice({
      vendorId: 0x4000,
      productId: 0x0040,
      productName: 'Opened HID',
      opened: false
    })

    const requestDevice = vi.fn()
      .mockResolvedValueOnce([openedDevice, closedDevice])
      .mockResolvedValueOnce([reconnectedDevice])
    vi.stubGlobal('navigator', { hid: { requestDevice } })

    const store = useDeviceStore()
    await store.connectHid()

    const openedId = `${0x4000}:${0x0040}:Opened HID`
    const closedId = `${0x4000}:${0x0041}:Closed HID`

    await store.disconnectHid(openedId)
    expect(openedDevice.close).toHaveBeenCalledTimes(1)
    expect(store._hidHandles.has(openedId)).toBe(false)
    expect(store.hidDevices.map(d => d.id)).toEqual([closedId])

    await store.disconnectHid(closedId)
    expect(closedDevice.close).not.toHaveBeenCalled()
    expect(store.hidDevices).toHaveLength(0)

    await store.connectHid()
    expect(store.hidDevices).toHaveLength(1)
    expect(store.hidDevices[0]?.id).toBe(openedId)
    expect(store._hidHandles.get(openedId)).toBe(reconnectedDevice)
  })
})
