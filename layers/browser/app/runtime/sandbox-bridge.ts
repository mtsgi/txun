import { storageLock, useAppStorage } from '#layers/txunos-core/app/composables/useAppStorage'
import { resetting } from '#layers/txunos-core/app/utils/reset-gate'
import type { FileDialogApi } from '#layers/txunos-core/app/composables/useFileDialog'
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import type { SandboxEventMessage } from '../types/runtime'
import type { DevToolsConsoleEntry, DevToolsNetworkEntry, SitePermissions } from '../types/site'
import { siteStorageKey } from '../utils/address'
import { resolveWithinRoot } from '../utils/path-security'
import { TXUN_LOCAL_MODULE_PREFIX } from './module-rewriter'
import type { BuiltPagePayload, VirtualSiteServer } from './virtual-server'

export const MAX_STORAGE_KEYS_PER_SITE = 1000
export const MAX_STORAGE_VALUE_BYTES = 2 * 1024 * 1024
export const MAX_STORAGE_TOTAL_BYTES = 16 * 1024 * 1024
export const MAX_PICKED_FILE_BYTES = 16 * 1024 * 1024
export const MAX_SAVE_FILE_BYTES = 16 * 1024 * 1024
export const MAX_DEVTOOLS_ENTRIES = 500

const storageEncoder = new TextEncoder()
const inProcessSiteLocks = new Map<string, Promise<void>>()

/** サイト永続ストレージの 1 値の UTF-8 バイト長を算出する。 */
export function measureSiteStorageValueBytes(value: string): number {
  return storageEncoder.encode(value).byteLength
}

/**
 * 同一サイトストレージに対する容量確認と書き込みを一体の排他処理として直列化する。
 * 同一タブ内の複数 Browser タブ／独立 Web アプリ間、および複数ホストタブ間（Web Locks）と
 * Core のサイトデータ削除（`useAppStorage.clear()` / `resetStorageScope()`）を同一ロック名で協調させる。
 */
async function withExclusiveSiteStorageLock<T>(storageKey: string, op: () => Promise<T>): Promise<T> {
  const ns = JSON.stringify([storageKey, 'data'])
  const runInProcess = async (): Promise<T> => {
    const prev = inProcessSiteLocks.get(ns) ?? Promise.resolve()
    let release!: () => void
    const next = new Promise<void>((resolve) => {
      release = resolve
    })
    const queued = prev.then(() => next)
    inProcessSiteLocks.set(ns, queued)
    await prev
    try {
      return await op()
    } finally {
      release()
      if (inProcessSiteLocks.get(ns) === queued) inProcessSiteLocks.delete(ns)
    }
  }
  return storageLock(ns, runInProcess)
}

export interface SandboxBridgeFileOps {
  readFileBlob: (ref: FileRef) => Promise<Blob>
  writeFile: (ref: FileRef, content: Blob, options?: { overwrite?: boolean }) => Promise<void>
}

export interface SandboxBridgeCallbacks {
  getPermissions: () => SitePermissions
  getCurrentGeneration: () => number
  onTitle?: (title: string) => void
  onNavigateLocal?: (path: string, query: string, hash: string) => void
  onNavigateExternal?: (url: string) => void
  onHistoryChange?: (mode: 'push' | 'replace', path: string, query: string, hash: string) => void
  onActivity?: (active: boolean) => void
  onConsole?: (entry: DevToolsConsoleEntry) => void
  onNetwork?: (entry: DevToolsNetworkEntry) => void
  onReady?: (title?: string) => void
  onSiteStorageMutated?: (siteId: string) => void
}

/**
 * 信頼済みの親側 MessageChannel RPC コントローラー。
 * すべての要求について受付時と非同期完了直前の二段階で
 * MessagePort 一致・セッション有効性・権限世代・ストレージ削除ゲートを再検証する。
 */
export class SandboxBridgeController {
  private channel: MessageChannel | null = null
  private port: MessagePort | null = null
  private disposed = false
  private readonly abortController = new AbortController()
  private readonly storageKey: string

  constructor(
    private readonly server: VirtualSiteServer,
    private readonly sessionId: string,
    private readonly expectedGeneration: number,
    private readonly siteId: string,
    private readonly fileDialog: FileDialogApi | null,
    private readonly fileOps: SandboxBridgeFileOps,
    private readonly callbacks: SandboxBridgeCallbacks
  ) {
    this.storageKey = siteStorageKey(siteId)
  }

  /** セッション・権限世代・削除ゲートがいずれも有効か検証する。 */
  private assertAuthorized(msgSessionId?: string, msgGeneration?: number): void {
    if (this.disposed || this.abortController.signal.aborted) {
      throw new DOMException('Session closed', 'AbortError')
    }
    if (msgSessionId !== undefined && msgSessionId !== this.sessionId) {
      throw new DOMException('Session mismatch', 'SecurityError')
    }
    if (msgGeneration !== undefined && msgGeneration !== this.expectedGeneration) {
      throw new DOMException('Stale permission generation', 'SecurityError')
    }
    if (this.callbacks.getCurrentGeneration() !== this.expectedGeneration) {
      throw new DOMException('Permissions changed; reload required', 'SecurityError')
    }
    if (!this.server.isSessionValid(this.sessionId, this.expectedGeneration)) {
      throw new DOMException('Virtual delivery session expired', 'SecurityError')
    }
    if (resetting(this.storageKey) || resetting('browser')) {
      throw new DOMException('Site storage reset in progress', 'AbortError')
    }
  }

  /** 外枠 iframe の load 時に専用 MessageChannel を接続し、初期ブートペイロードをゼロコピー転送する。 */
  attach(outerIframe: HTMLIFrameElement, payload: BuiltPagePayload): void {
    if (this.disposed || !outerIframe.contentWindow) return
    if (typeof MessageChannel === 'undefined') return

    this.channel = new MessageChannel()
    this.port = this.channel.port1
    this.port.onmessage = (event: MessageEvent) => {
      void this.handlePortMessage(event)
    }

    // 外枠リレーへ port2 を一度だけ転送
    outerIframe.contentWindow.postMessage(
      {
        type: 'txun-sandbox-init',
        sessionId: this.sessionId,
        generation: this.expectedGeneration
      },
      '*',
      [this.channel.port2]
    )

    // 初期ペイロードのバイナリ資産を Transferable ArrayBuffer として転送（不要コピー回避）
    const transfers: Transferable[] = []
    const bootAssets = payload.assets.map((asset) => {
      const buf = asset.bytes.buffer.slice(asset.bytes.byteOffset, asset.bytes.byteOffset + asset.bytes.byteLength)
      transfers.push(buf)
      return { path: asset.path, mime: asset.mime, buffer: buf }
    })

    // 初期構築時の診断（404 / 権限エラー）を DevTools Network へ記録
    for (const diag of payload.diagnostics) {
      this.callbacks.onNetwork?.({
        id: `net-${crypto.randomUUID()}`,
        url: diag.url,
        method: 'GET',
        status: diag.status,
        durationMs: 0,
        resourceType: diag.resourceType,
        error: diag.error,
        timestamp: Date.now()
      })
    }

    this.port.postMessage(
      {
        __txunBoot: true,
        boot: {
          stylesheets: payload.stylesheets,
          scripts: payload.scripts,
          modules: payload.modules,
          assets: bootAssets
        }
      },
      transfers
    )
  }

  private async handlePortMessage(event: MessageEvent): Promise<void> {
    if (this.disposed || event.target !== this.port) return
    const data = event.data as Record<string, unknown> | null
    if (!data || typeof data !== 'object') return

    if (data.__txunEvent && data.event && typeof data.event === 'object') {
      this.handleSandboxEvent(data.event as SandboxEventMessage)
      return
    }

    if (!data.__txunRpc || typeof data.id !== 'number' || typeof data.method !== 'string') return

    const id = data.id
    const method = data.method
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId : ''
    const generation = typeof data.generation === 'number' ? data.generation : -1
    const params = (data.params && typeof data.params === 'object' ? data.params : {}) as Record<string, unknown>

    try {
      // Phase 1 検証（非同期実行前）
      this.assertAuthorized(sessionId, generation)
      const { result, transfer } = await this.dispatchRpc(method, params)
      // Phase 2 検証（非同期完了後・返却直前）
      this.assertAuthorized(sessionId, generation)
      this.port?.postMessage({ __txunRpcReply: true, id, ok: true, result }, transfer ?? [])
    } catch (error) {
      if (this.disposed) return
      const err = error instanceof Error ? error : new Error(String(error))
      try {
        this.port?.postMessage({
          __txunRpcReply: true,
          id,
          ok: false,
          error: err.message,
          errorName: err.name
        })
      } catch {
        // ポート閉鎖済みは無視
      }
    }
  }

  private handleSandboxEvent(ev: SandboxEventMessage): void {
    try {
      this.assertAuthorized(ev.sessionId, ev.generation)
    } catch {
      return
    }

    switch (ev.kind) {
      case 'ready':
        this.callbacks.onReady?.(ev.title)
        break
      case 'title':
        this.callbacks.onTitle?.(ev.title)
        break
      case 'navigate-local':
        this.callbacks.onNavigateLocal?.(ev.path, ev.query, ev.hash)
        break
      case 'navigate-external':
        this.callbacks.onNavigateExternal?.(ev.url)
        break
      case 'history':
        this.callbacks.onHistoryChange?.(ev.mode, ev.path, ev.query, ev.hash)
        break
      case 'activity':
        this.callbacks.onActivity?.(ev.active)
        break
      case 'console':
        this.callbacks.onConsole?.({
          id: `log-${crypto.randomUUID()}`,
          level: ev.level,
          text: String(ev.text).slice(0, 4096),
          timestamp: ev.timestamp || Date.now()
        })
        break
      case 'network':
        this.callbacks.onNetwork?.({
          id: `net-${crypto.randomUUID()}`,
          url: String(ev.url).slice(0, 2048),
          method: String(ev.method || 'GET').slice(0, 16),
          status: ev.status,
          durationMs: Number.isFinite(ev.durationMs) ? Math.max(0, Math.round(ev.durationMs)) : 0,
          resourceType: String(ev.resourceType || 'fetch').slice(0, 32),
          error: ev.error ? String(ev.error).slice(0, 512) : undefined,
          timestamp: ev.timestamp || Date.now()
        })
        break
    }
  }

  private async dispatchRpc(
    method: string,
    params: Record<string, unknown>
  ): Promise<{ result: unknown, transfer?: Transferable[] }> {
    const permissions = this.callbacks.getPermissions()

    if (method === 'fetch' || method === 'asset') {
      if (!permissions.localFetch) {
        const raw = typeof params.path === 'string' ? params.path : ''
        this.callbacks.onNetwork?.({
          id: `net-${crypto.randomUUID()}`,
          url: raw,
          method: String(params.method || 'GET'),
          status: 'blocked',
          durationMs: 0,
          resourceType: method,
          error: 'Local resource fetch disabled',
          timestamp: Date.now()
        })
        throw new DOMException('Local resource fetch is disabled', 'SecurityError')
      }
      const rawPath = typeof params.path === 'string' ? params.path : ''
      const basePath = typeof params.basePath === 'string' ? params.basePath : '/'
      const reqMethod = typeof params.method === 'string' ? params.method : 'GET'
      const started = performance.now()
      const res = await this.server.handleRequest({
        sessionId: this.sessionId,
        method: reqMethod,
        rawPath,
        basePath,
        isNavigation: false
      }, this.expectedGeneration)
      this.assertAuthorized()
      this.callbacks.onNetwork?.({
        id: `net-${crypto.randomUUID()}`,
        url: res.resolvedPath || rawPath,
        method: reqMethod,
        status: res.status,
        durationMs: Math.round(performance.now() - started),
        resourceType: method,
        error: res.status >= 400 ? res.statusText : undefined,
        timestamp: Date.now()
      })
      const buf = res.body.buffer.slice(res.body.byteOffset, res.body.byteOffset + res.body.byteLength)
      return {
        result: {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
          mime: res.mime,
          resolvedPath: res.resolvedPath,
          body: buf
        },
        transfer: [buf]
      }
    }

    if (method === 'module') {
      if (!permissions.javascript || !permissions.localFetch) {
        throw new DOMException('Module execution is disabled', 'SecurityError')
      }
      const session = this.server.getSession(this.sessionId)
      if (!session) throw new DOMException('Session unavailable', 'SecurityError')
      const specifier = typeof params.specifier === 'string' ? params.specifier : ''
      const basePath = typeof params.basePath === 'string' ? params.basePath : '/'
      const resolved = resolveWithinRoot(session.rootRef.path, specifier, basePath)
      if (!resolved) throw new DOMException('Module path outside root', 'SecurityError')
      const loaded = new Set<string>(
        Array.isArray(params.loadedKeys)
          ? params.loadedKeys
              .filter((k): k is string => typeof k === 'string' && k.startsWith(TXUN_LOCAL_MODULE_PREFIX))
              .map(k => k.slice(TXUN_LOCAL_MODULE_PREFIX.length))
          : []
      )
      const started = performance.now()
      const graph = await this.server.resolveModuleGraph(this.sessionId, this.expectedGeneration, [resolved.relativePath], loaded)
      this.assertAuthorized()
      for (const miss of graph.missing) {
        this.callbacks.onNetwork?.({
          id: `net-${crypto.randomUUID()}`,
          url: miss.path,
          method: 'GET',
          status: miss.status,
          durationMs: Math.round(performance.now() - started),
          resourceType: 'script',
          error: 'Dynamic module not found',
          timestamp: Date.now()
        })
      }
      const entryKey = `${TXUN_LOCAL_MODULE_PREFIX}${resolved.relativePath}`
      if (!graph.modules[entryKey] && !loaded.has(resolved.relativePath)) {
        throw new TypeError(`Module not found: ${resolved.relativePath}`)
      }
      this.callbacks.onNetwork?.({
        id: `net-${crypto.randomUUID()}`,
        url: resolved.relativePath,
        method: 'GET',
        status: 200,
        durationMs: Math.round(performance.now() - started),
        resourceType: 'script',
        timestamp: Date.now()
      })
      return { result: { entryKey, modules: graph.modules } }
    }

    if (method.startsWith('storage.')) {
      return { result: await this.handleStorageRpc(method, params) }
    }

    if (method === 'files.pick') {
      return this.handleFilesPick(params)
    }

    if (method === 'files.save') {
      return { result: await this.handleFilesSave(params) }
    }

    throw new DOMException(`Unknown bridge method: ${method}`, 'NotSupportedError')
  }

  private async handleStorageRpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    // 操作開始前にストレージハンドルを取得（世代固定）
    const area = useAppStorage(this.storageKey, 'data')
    this.assertAuthorized()

    if (method === 'storage.getItem') {
      const key = typeof params.key === 'string' ? params.key : ''
      if (!key || key.length > 256) throw new TypeError('Invalid storage key')
      const value = await area.loadState<string>(`kv:${key}`)
      this.assertAuthorized()
      return value
    }

    if (method === 'storage.setItem') {
      const key = typeof params.key === 'string' ? params.key : ''
      const value = typeof params.value === 'string' ? params.value : ''
      if (!key || key.length > 256) throw new TypeError('Invalid storage key')
      const nextValueBytes = measureSiteStorageValueBytes(value)
      if (nextValueBytes > MAX_STORAGE_VALUE_BYTES) {
        throw new DOMException('Storage value exceeds 2 MiB limit', 'QuotaExceededError')
      }

      await withExclusiveSiteStorageLock(this.storageKey, async () => {
        this.assertAuthorized()
        const existing = await area.entries<string>('kv:')
        this.assertAuthorized()

        const targetKey = `kv:${key}`
        let hasKey = false
        let existingKeyBytes = 0
        let currentTotalBytes = 0
        for (const [entryKey, entryVal] of existing) {
          const entryBytes = typeof entryVal === 'string'
            ? measureSiteStorageValueBytes(entryVal)
            : measureSiteStorageValueBytes(JSON.stringify(entryVal ?? ''))
          currentTotalBytes += entryBytes
          if (entryKey === targetKey) {
            hasKey = true
            existingKeyBytes = entryBytes
          }
        }

        if (!hasKey && existing.length >= MAX_STORAGE_KEYS_PER_SITE) {
          throw new DOMException('Site storage key limit reached', 'QuotaExceededError')
        }

        // 既存キー更新時は変更前の容量を差し引いて判定する。
        // 既に上限超過データが存在しても自動削除せず、増加を伴う書き込みのみ QuotaExceededError で拒否する。
        const nextTotalBytes = currentTotalBytes - existingKeyBytes + nextValueBytes
        const exceedsTotalLimit = nextTotalBytes > MAX_STORAGE_TOTAL_BYTES
        const isNonGrowingUpdate = hasKey && nextValueBytes <= existingKeyBytes
        if (exceedsTotalLimit && !isNonGrowingUpdate) {
          throw new DOMException('Site storage exceeds 16 MiB total limit', 'QuotaExceededError')
        }

        // 副作用確定直前にセッション・権限世代・削除ゲートを再検証
        this.assertAuthorized()
        await area.saveState(targetKey, value)
      })

      this.callbacks.onSiteStorageMutated?.(this.siteId)
      return undefined
    }

    if (method === 'storage.removeItem') {
      const key = typeof params.key === 'string' ? params.key : ''
      if (!key || key.length > 256) throw new TypeError('Invalid storage key')
      await withExclusiveSiteStorageLock(this.storageKey, async () => {
        this.assertAuthorized()
        await area.deleteState(`kv:${key}`)
      })
      this.callbacks.onSiteStorageMutated?.(this.siteId)
      return undefined
    }

    if (method === 'storage.clear') {
      let cleared = false
      await withExclusiveSiteStorageLock(this.storageKey, async () => {
        this.assertAuthorized()
        const existing = await area.entries<string>('kv:')
        this.assertAuthorized()
        if (existing.length > 0) {
          await area.transaction(existing.map(([key]) => ({ key })))
          cleared = true
        }
      })
      if (cleared) this.callbacks.onSiteStorageMutated?.(this.siteId)
      return undefined
    }

    if (method === 'storage.keys') {
      const existing = await area.entries<string>('kv:')
      this.assertAuthorized()
      return existing.map(([k]) => k.slice(3))
    }

    if (method === 'storage.usage') {
      const bytes = await area.usage()
      this.assertAuthorized()
      return bytes
    }

    throw new DOMException(`Unsupported storage method: ${method}`, 'NotSupportedError')
  }

  private async handleFilesPick(params: Record<string, unknown>): Promise<{ result: unknown, transfer: Transferable[] }> {
    if (!this.fileDialog) throw new DOMException('File dialog is unavailable', 'NotSupportedError')
    const multiple = Boolean(params.multiple)
    const extensions = Array.isArray(params.extensions)
      ? params.extensions.filter((e): e is string => typeof e === 'string').slice(0, 32)
      : undefined
    const formats = extensions?.length ? [{ id: 'custom', label: extensions.join(', '), extensions }] : undefined
    const title = typeof params.title === 'string' ? params.title.slice(0, 120) : undefined

    const picked = multiple
      ? await this.fileDialog.openFiles({ title, formats })
      : (() => this.fileDialog!.openFile({ title, formats }).then(ref => ref ? [ref] : null))()
    const refs = await picked
    this.assertAuthorized()
    if (!refs || refs.length === 0) return { result: [], transfer: [] }

    const transfers: Transferable[] = []
    const items: Array<{ name: string, type: string, size: number, lastModified: number, buffer: ArrayBuffer }> = []
    for (const ref of refs) {
      this.assertAuthorized()
      const blob = await this.fileOps.readFileBlob(ref)
      if (blob.size > MAX_PICKED_FILE_BYTES) {
        throw new DOMException('Selected file exceeds 16 MiB bridge limit', 'QuotaExceededError')
      }
      const buffer = await blob.arrayBuffer()
      this.assertAuthorized()
      transfers.push(buffer)
      const name = ref.path.split('/').pop() || 'file'
      items.push({
        name,
        type: blob.type || 'application/octet-stream',
        size: blob.size,
        lastModified: 'lastModified' in blob && typeof (blob as File).lastModified === 'number' ? (blob as File).lastModified : Date.now(),
        buffer
      })
    }
    return { result: items, transfer: transfers }
  }

  private async handleFilesSave(params: Record<string, unknown>): Promise<{ saved: boolean, name?: string, bytes?: number }> {
    if (!this.fileDialog) throw new DOMException('File dialog is unavailable', 'NotSupportedError')
    const rawBuffer = params.buffer instanceof ArrayBuffer ? params.buffer : new ArrayBuffer(0)
    if (rawBuffer.byteLength > MAX_SAVE_FILE_BYTES) {
      throw new DOMException('File content exceeds 16 MiB bridge limit', 'QuotaExceededError')
    }
    const suggestedName = typeof params.suggestedName === 'string' ? params.suggestedName.slice(0, 180) : 'untitled.txt'
    const mimeType = typeof params.mimeType === 'string' ? params.mimeType : 'application/octet-stream'
    const extensions = Array.isArray(params.extensions)
      ? params.extensions.filter((e): e is string => typeof e === 'string').slice(0, 32)
      : undefined
    const formats = extensions?.length ? [{ id: 'custom', label: extensions.join(', '), extensions }] : undefined
    const title = typeof params.title === 'string' ? params.title.slice(0, 120) : undefined

    const saveResult = await this.fileDialog.saveFile({ title, suggestedName, formats })
    // 副作用（ファイル書き込み）直前にセッションと世代を再検証
    this.assertAuthorized()
    if (!saveResult) return { saved: false }

    const blob = new Blob([rawBuffer], { type: mimeType })
    await this.fileOps.writeFile(saveResult.file, blob, { overwrite: saveResult.overwrite })
    this.assertAuthorized()
    const savedName = saveResult.file.path.split('/').pop() || suggestedName
    return { saved: true, name: savedName, bytes: rawBuffer.byteLength }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.abortController.abort(new DOMException('Sandbox bridge disposed', 'AbortError'))
    if (this.port) {
      this.port.onmessage = null
      try {
        this.port.close()
      } catch {
        // already closed
      }
      this.port = null
    }
    this.channel = null
    this.server.revokeSession(this.sessionId)
  }
}
