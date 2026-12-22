import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStorage } from '#imports'
import { holdReset, releaseReset } from '#layers/txunos-core/app/utils/reset-gate'
import {
  MAX_STORAGE_KEYS_PER_SITE,
  MAX_STORAGE_TOTAL_BYTES,
  MAX_STORAGE_VALUE_BYTES,
  measureSiteStorageValueBytes,
  SandboxBridgeController
} from '#layers/txunos-browser/app/runtime/sandbox-bridge'
import { VirtualSiteServer } from '#layers/txunos-browser/app/runtime/virtual-server'
import type { SitePermissions } from '#layers/txunos-browser/app/types/site'
import { makeLocalSiteId, siteStorageKey } from '#layers/txunos-browser/app/utils/address'

interface RpcReply {
  __txunRpcReply: true
  id: number
  ok: boolean
  result?: unknown
  error?: string
  errorName?: string
}

function createBridgeHarness(options: {
  server: VirtualSiteServer
  siteId: string
  generationRef: { value: number }
}) {
  const perms: SitePermissions = {
    siteId: options.siteId,
    kind: 'local',
    javascript: true,
    localFetch: true,
    allowedOrigins: [],
    camera: 'block',
    microphone: 'block',
    updatedAt: 0
  }
  const session = options.server.createSession({
    siteId: options.siteId,
    rootRef: { mountId: 'txunos-default', path: '/quota-site' },
    entryPage: '/index.html',
    mode: 'static',
    permissionGeneration: options.generationRef.value
  })

  const bridge = new SandboxBridgeController(
    options.server,
    session.sessionId,
    options.generationRef.value,
    options.siteId,
    null,
    {
      readFileBlob: async () => new Blob([]),
      writeFile: async () => {}
    },
    {
      getPermissions: () => perms,
      getCurrentGeneration: () => options.generationRef.value
    }
  )

  let clientPort!: MessagePort
  const fakeIframe = {
    contentWindow: {
      postMessage(_msg: unknown, _targetOrigin: string, transfer?: Transferable[]) {
        clientPort = transfer?.[0] as MessagePort
      }
    }
  } as unknown as HTMLIFrameElement

  bridge.attach(fakeIframe, {
    status: 200,
    resolvedPath: '/index.html',
    is404: false,
    isFallbackHtml: false,
    title: 'Quota Test',
    headHtml: '',
    htmlAttributes: {},
    bodyAttributes: {},
    bodyHtml: '',
    stylesheets: [],
    scripts: [],
    modules: {},
    assets: [],
    staticDataUrls: {},
    diagnostics: []
  })

  let nextId = 1
  const pending = new Map<number, (reply: RpcReply) => void>()
  clientPort.onmessage = (event: MessageEvent) => {
    const data = event.data as RpcReply | { __txunBoot?: boolean }
    if (data && '__txunRpcReply' in data && data.__txunRpcReply) {
      pending.get(data.id)?.(data)
      pending.delete(data.id)
    }
  }

  function rpc(method: string, params: Record<string, unknown> = {}): Promise<RpcReply> {
    const id = nextId++
    return new Promise<RpcReply>((resolve) => {
      pending.set(id, resolve)
      clientPort.postMessage({
        __txunRpc: true,
        id,
        method,
        sessionId: session.sessionId,
        generation: options.generationRef.value,
        params
      })
    })
  }

  return {
    bridge,
    session,
    rpc,
    dispose: () => {
      try {
        clientPort.close()
      } catch {
        // ignore
      }
      bridge.dispose()
    }
  }
}

describe('SandboxBridge site storage quota enforcement (2 MiB/key, 16 MiB/site, 1000 keys, concurrency)', () => {
  const siteId = makeLocalSiteId('txunos-default', '/quota-site')
  const storageKey = siteStorageKey(siteId)
  let server: VirtualSiteServer

  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    vi.stubGlobal('IDBKeyRange', IDBKeyRange)
    server = new VirtualSiteServer({
      stat: async () => {
        throw new Error('ENOENT')
      },
      readFileBlob: async () => new Blob([])
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('enforces 2 MiB per key, 16 MiB total per site, UTF-8 byte counting, and subtracts prior value size on update', async () => {
    const gen = { value: 1 }
    const harness = createBridgeHarness({ server, siteId, generationRef: gen })
    try {
      // UTF-8 multi-byte measurement (each Japanese char is 3 bytes)
      expect(measureSiteStorageValueBytes('あいう')).toBe(9)

      // 1. Single key > 2 MiB rejected with QuotaExceededError
      const overSingle = 'a'.repeat(MAX_STORAGE_VALUE_BYTES + 1)
      const rOverSingle = await harness.rpc('storage.setItem', { key: 'too-big', value: overSingle })
      expect(rOverSingle.ok).toBe(false)
      expect(rOverSingle.errorName).toBe('QuotaExceededError')

      // 2. Fill exactly 16 MiB (8 × 2 MiB)
      const chunk2MiB = 'x'.repeat(MAX_STORAGE_VALUE_BYTES)
      for (let i = 0; i < 8; i++) {
        const res = await harness.rpc('storage.setItem', { key: `k${i}`, value: chunk2MiB })
        expect(res.ok, `chunk ${i}`).toBe(true)
      }

      // 3. Adding even 1 more byte exceeds 16 MiB -> QuotaExceededError, existing data untouched
      const rExceedTotal = await harness.rpc('storage.setItem', { key: 'overflow', value: '!' })
      expect(rExceedTotal.ok).toBe(false)
      expect(rExceedTotal.errorName).toBe('QuotaExceededError')
      const rCheck = await harness.rpc('storage.getItem', { key: 'overflow' })
      expect(rCheck.ok).toBe(true)
      expect(rCheck.result).toBeNull()

      // 4. Updating existing 2 MiB key with another 2 MiB value succeeds (old bytes subtracted)
      const replaced2MiB = 'y'.repeat(MAX_STORAGE_VALUE_BYTES)
      const rReplaceSame = await harness.rpc('storage.setItem', { key: 'k0', value: replaced2MiB })
      expect(rReplaceSame.ok).toBe(true)

      // 5. Shrinking k0 to 1 MiB frees 1 MiB so another 1 MiB key fits, while 1 MiB + 1 byte still fails
      const chunk1MiB = 'z'.repeat(1024 * 1024)
      expect((await harness.rpc('storage.setItem', { key: 'k0', value: chunk1MiB })).ok).toBe(true)
      const rTooLarge = await harness.rpc('storage.setItem', { key: 'k8', value: `${chunk1MiB}!` })
      expect(rTooLarge.ok).toBe(false)
      expect(rTooLarge.errorName).toBe('QuotaExceededError')
      expect((await harness.rpc('storage.setItem', { key: 'k8', value: chunk1MiB })).ok).toBe(true)

      // Existing value of k0 stayed intact after rejected write
      const verifyK0 = await harness.rpc('storage.getItem', { key: 'k0' })
      expect(verifyK0.result).toBe(chunk1MiB)
    } finally {
      harness.dispose()
    }
  })

  it('enforces 1,000 key limit and safely handles pre-existing over-quota data without auto-deletion', async () => {
    const gen = { value: 1 }
    const area = useAppStorage(storageKey, 'data')

    // Pre-seed 1,000 keys directly
    await area.transaction(
      Array.from({ length: MAX_STORAGE_KEYS_PER_SITE }, (_, i) => ({ key: `kv:item-${i}`, value: 'v' }))
    )

    const harness = createBridgeHarness({ server, siteId, generationRef: gen })
    try {
      // 1,001st key rejected with QuotaExceededError
      const r1001 = await harness.rpc('storage.setItem', { key: 'item-1000', value: 'v' })
      expect(r1001.ok).toBe(false)
      expect(r1001.errorName).toBe('QuotaExceededError')

      // Updating existing key #0 still succeeds
      const rUpdate = await harness.rpc('storage.setItem', { key: 'item-0', value: 'updated' })
      expect(rUpdate.ok).toBe(true)

      // Clear keys and seed pre-existing > 16 MiB data (9 × 2 MiB = 18 MiB)
      expect((await harness.rpc('storage.clear')).ok).toBe(true)
      const chunk2MiB = 'p'.repeat(MAX_STORAGE_VALUE_BYTES)
      await area.transaction(
        Array.from({ length: 9 }, (_, i) => ({ key: `kv:legacy-${i}`, value: chunk2MiB }))
      )

      // Pre-existing over-quota data MUST NOT be auto-deleted; growing / new writes rejected
      const rNew = await harness.rpc('storage.setItem', { key: 'fresh', value: '1' })
      expect(rNew.ok).toBe(false)
      expect(rNew.errorName).toBe('QuotaExceededError')

      // Existing data remains completely intact
      const rKeys = await harness.rpc('storage.keys')
      expect((rKeys.result as string[])).toHaveLength(9)

      // Shrinking update on an existing key is allowed so sites can recover gracefully
      const rShrink = await harness.rpc('storage.setItem', { key: 'legacy-0', value: 'small' })
      expect(rShrink.ok).toBe(true)

      // removeItem and clear remain allowed
      expect((await harness.rpc('storage.removeItem', { key: 'legacy-1' })).ok).toBe(true)
      expect((await harness.rpc('storage.clear')).ok).toBe(true)
      expect((await harness.rpc('storage.keys')).result).toEqual([])
    } finally {
      harness.dispose()
    }
  })

  it('prevents quota overrun across concurrent multi-tab / Browser + Web App writes and rejects writes during reset or permission change', async () => {
    const gen = { value: 1 }
    // Simulate Browser tab + standalone Web App targeting the exact same local site concurrently
    const browserTab = createBridgeHarness({ server, siteId, generationRef: gen })
    const webApp = createBridgeHarness({ server, siteId, generationRef: gen })

    try {
      // Pre-fill 14 MiB (7 × 2 MiB) so only 2 MiB remains
      const chunk2MiB = 'm'.repeat(MAX_STORAGE_VALUE_BYTES)
      for (let i = 0; i < 7; i++) {
        expect((await browserTab.rpc('storage.setItem', { key: `base-${i}`, value: chunk2MiB })).ok).toBe(true)
      }

      // Launch 4 concurrent 2 MiB writes across BOTH controllers simultaneously (only 1 can fit!)
      const results = await Promise.all([
        browserTab.rpc('storage.setItem', { key: 'race-a', value: chunk2MiB }),
        webApp.rpc('storage.setItem', { key: 'race-b', value: chunk2MiB }),
        browserTab.rpc('storage.setItem', { key: 'race-c', value: chunk2MiB }),
        webApp.rpc('storage.setItem', { key: 'race-d', value: chunk2MiB })
      ])

      const succeeded = results.filter(r => r.ok)
      const quotaRejected = results.filter(r => !r.ok && r.errorName === 'QuotaExceededError')
      expect(succeeded).toHaveLength(1)
      expect(quotaRejected).toHaveLength(3)

      // Verify actual persisted total bytes NEVER exceeded 16 MiB
      const area = useAppStorage(storageKey, 'data')
      const persisted = await area.entries<string>('kv:')
      const totalBytes = persisted.reduce((sum, [, val]) => sum + measureSiteStorageValueBytes(val), 0)
      expect(totalBytes).toBe(MAX_STORAGE_TOTAL_BYTES)

      // Concurrent site data reset gate rejects writes with AbortError
      holdReset(storageKey, 'test-reset-token')
      try {
        const duringReset = await browserTab.rpc('storage.setItem', { key: 'base-0', value: 'sm' })
        expect(duringReset.ok).toBe(false)
        expect(duringReset.errorName).toBe('AbortError')
      } finally {
        releaseReset(storageKey, 'test-reset-token')
      }

      // Permission generation bump rejects stale controller writes with SecurityError
      gen.value = 2
      const afterPermChange = await webApp.rpc('storage.setItem', { key: 'base-0', value: 'sm' })
      expect(afterPermChange.ok).toBe(false)
      expect(afterPermChange.errorName).toBe('SecurityError')
    } finally {
      browserTab.dispose()
      webApp.dispose()
    }
  })
})
