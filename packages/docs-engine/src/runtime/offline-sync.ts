import type {
  DocsApiBundle,
  DocsCatalog,
  DocsLocale,
  DocsManifest,
  DocsManifestAsset,
  DocsOfflineUnavailableReason,
  DocsPage,
  DocsSearchIndex,
  DocsSyncProgress
} from './types'

const META_DB_NAME = 'txunos-developer-docs-meta'
const META_DB_VERSION = 1
const META_STORE_NAME = 'committed'

/** コミット済みドキュメントバージョンのメタデータ。 */
export interface CommittedDocsRecord {
  scope: string
  version: string
  commit: string
  generatedAt: string
  contentHash: string
  cacheName: string
  assetPaths: string[]
  totalBytes: number
  committedAt: number
}

/** コミットポインタの永続化インターフェース（テスト差し替え対応）。 */
export interface DocsMetaStore {
  get(scope: string): Promise<CommittedDocsRecord | null>
  set(record: CommittedDocsRecord): Promise<void>
  delete(scope: string): Promise<void>
}

/** ランタイム（SW・シェル・JS/CSS）のオフライン保存確認結果。 */
export interface RuntimeOfflineVerification {
  swActive: boolean
  shellCached: boolean
  verifiedAssets: string[]
  missingAssets: string[]
  reason?: DocsOfflineUnavailableReason
}

/** オフライン同期マネージャの外部依存（テスト注入対応）。 */
export interface DocsOfflineSyncEnv {
  baseURL: string
  origin?: string
  fetch?: typeof fetch
  caches?: CacheStorage
  metaStore?: DocsMetaStore
  verifyRuntimeOffline?: (scopeUrl: string, cachesApi?: CacheStorage, fetchFn?: typeof fetch) => Promise<RuntimeOfflineVerification>
  concurrency?: number
}

/** スコープごとに一意なキャッシュ名接頭辞を返す。 */
export function docsCachePrefixForScope(scopePath: string): string {
  const normalized = normalizeScopePath(scopePath)
  return `txunos-docs:${encodeURIComponent(normalized)}:`
}

/** コミット済みキャッシュ名を生成する。 */
export function docsCommittedCacheName(scopePath: string, contentHash: string): string {
  return `${docsCachePrefixForScope(scopePath)}v:${contentHash}`
}

/** ステージング用の一時キャッシュ名を生成する。 */
export function docsStagingCacheName(scopePath: string, contentHash: string, nonce: string): string {
  return `${docsCachePrefixForScope(scopePath)}staging:${contentHash}:${nonce}`
}

/** パスを先頭・末尾スラッシュ付きに正規化する。 */
export function normalizeScopePath(baseURL: string): string {
  const trimmed = baseURL.trim() || '/'
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`
}

function createIndexedDbMetaStore(): DocsMetaStore {
  function openDb(): Promise<IDBDatabase> {
    return new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not available'))
        return
      }
      const req = indexedDB.open(META_DB_NAME, META_DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(META_STORE_NAME)) {
          db.createObjectStore(META_STORE_NAME, { keyPath: 'scope' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }

  return {
    async get(scope: string): Promise<CommittedDocsRecord | null> {
      if (typeof indexedDB === 'undefined') return null
      const db = await openDb()
      return new Promise<CommittedDocsRecord | null>((resolve, reject) => {
        const tx = db.transaction(META_STORE_NAME, 'readonly')
        const req = tx.objectStore(META_STORE_NAME).get(scope)
        req.onsuccess = () => resolve((req.result as CommittedDocsRecord | undefined) ?? null)
        req.onerror = () => reject(req.error)
      })
    },
    async set(record: CommittedDocsRecord): Promise<void> {
      if (typeof indexedDB === 'undefined') return
      const db = await openDb()
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(META_STORE_NAME, 'readwrite')
        tx.objectStore(META_STORE_NAME).put(record)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
    },
    async delete(scope: string): Promise<void> {
      if (typeof indexedDB === 'undefined') return
      const db = await openDb()
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(META_STORE_NAME, 'readwrite')
        tx.objectStore(META_STORE_NAME).delete(scope)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
    }
  }
}

function collectSameOriginRuntimeAssets(scopeUrl: string): string[] {
  if (typeof document === 'undefined') return []
  const root = new URL(scopeUrl)
  const docsDataPrefix = `${root.pathname}developer-docs/`
  const urls = new Set<string>()

  const consider = (raw: string | null | undefined): void => {
    if (!raw) return
    try {
      const resolved = new URL(raw, root.href)
      if (resolved.origin !== root.origin) return
      if (!resolved.pathname.startsWith(root.pathname)) return
      if (resolved.pathname.startsWith(docsDataPrefix)) return
      if (resolved.pathname === `${root.pathname}_nuxt/builds/latest.json`) return
      if (resolved.pathname.startsWith(`${root.pathname}_nuxt/`) || /\.(?:js|mjs|css|woff2)$/.test(resolved.pathname)) {
        urls.add(resolved.href)
      }
    } catch {
      // ignore invalid URL
    }
  }

  for (const el of document.querySelectorAll('script[src]')) {
    consider(el.getAttribute('src'))
  }
  for (const el of document.querySelectorAll('link[rel="stylesheet"][href], link[rel="modulepreload"][href]')) {
    consider(el.getAttribute('href'))
  }
  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    for (const entry of performance.getEntriesByType('resource')) {
      consider(entry.name)
    }
  }

  return Array.from(urls)
}

async function findInSwCaches(cachesApi: CacheStorage, scopePath: string, url: string): Promise<Response | undefined> {
  const swPrefix = `txunos:${encodeURIComponent(scopePath)}:v`
  const docsPrefix = docsCachePrefixForScope(scopePath)
  const cacheNames = await cachesApi.keys()

  // 優先: 自スコープの OS Service Worker キャッシュ
  const scopedSwNames = cacheNames.filter(name => name.startsWith(swPrefix))
  for (const name of scopedSwNames) {
    const cache = await cachesApi.open(name)
    const match = await cache.match(url)
    if (match && match.status === 200) return match
  }

  // フォールバック: 自スコープの docs キャッシュを除く他のキャッシュ（互換 SW 等）
  for (const name of cacheNames) {
    if (name.startsWith(swPrefix) || name.startsWith(docsPrefix)) continue
    const cache = await cachesApi.open(name)
    const match = await cache.match(url)
    if (match && match.status === 200) return match
  }

  return undefined
}

async function waitForCacheEntry(
  cachesApi: CacheStorage,
  scopePath: string,
  url: string,
  attempts = 8,
  delayMs = 40
): Promise<Response | undefined> {
  for (let i = 0; i < attempts; i++) {
    const hit = await findInSwCaches(cachesApi, scopePath, url)
    if (hit) return hit
    if (i < attempts - 1) {
      await new Promise(resolve => setTimeout(resolve, delayMs))
    }
  }
  return undefined
}

/**
 * Service Worker の有効性および、オフライン再起動に必要なアプリシェル HTML・JS/CSS が
 * CacheStorage へ保存済みであることを確認する。
 */
export async function defaultVerifyRuntimeOffline(
  scopeUrl: string,
  cachesApi?: CacheStorage,
  fetchFn?: typeof fetch
): Promise<RuntimeOfflineVerification> {
  if (!cachesApi) {
    return {
      swActive: false,
      shellCached: false,
      verifiedAssets: [],
      missingAssets: [],
      reason: 'cache-api-unavailable'
    }
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      swActive: false,
      shellCached: false,
      verifiedAssets: [],
      missingAssets: [],
      reason: 'no-service-worker'
    }
  }

  let registration: ServiceWorkerRegistration | undefined
  try {
    registration = await navigator.serviceWorker.getRegistration(scopeUrl)
  } catch {
    registration = undefined
  }

  if (!registration || (!registration.active && !registration.installing && !registration.waiting)) {
    return {
      swActive: false,
      shellCached: false,
      verifiedAssets: [],
      missingAssets: [],
      reason: 'no-service-worker'
    }
  }

  // 初回登録直後の SW が activate / claim するまで短時間待機する。
  if (!registration.active || !navigator.serviceWorker.controller) {
    await new Promise<void>((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(done, 2500)
      navigator.serviceWorker.ready.then(() => {
        if (navigator.serviceWorker.controller) {
          done()
          return
        }
        const onController = () => {
          navigator.serviceWorker.removeEventListener('controllerchange', onController)
          done()
        }
        navigator.serviceWorker.addEventListener('controllerchange', onController, { once: true })
        setTimeout(() => {
          navigator.serviceWorker.removeEventListener('controllerchange', onController)
          done()
        }, 600)
      }).catch(done)
    })
  }

  const activeWorker = registration.active
  const swActive = Boolean(activeWorker && activeWorker.state === 'activated' && navigator.serviceWorker.controller)
  if (!swActive) {
    return {
      swActive: false,
      shellCached: false,
      verifiedAssets: [],
      missingAssets: [],
      reason: 'no-service-worker'
    }
  }

  const root = new URL(scopeUrl)
  const scopePath = normalizeScopePath(root.pathname)
  const doFetch = fetchFn ?? globalThis.fetch.bind(globalThis)

  // 1. アプリシェル HTML の保存確認
  let shellHit = await findInSwCaches(cachesApi, scopePath, root.href)
  if (!shellHit) {
    try {
      const res = await doFetch(root.href)
      if (res.ok) {
        shellHit = await waitForCacheEntry(cachesApi, scopePath, root.href)
      }
    } catch {
      // offline or fetch failed
    }
  }
  const shellCached = Boolean(shellHit && (shellHit.headers.get('content-type') ?? '').includes('text/html'))

  // 2. 描画・再起動に必要な JS / CSS 等の保存確認（未保存分は制御中 SW 経由で取得してキャッシュ化）
  const runtimeAssets = collectSameOriginRuntimeAssets(root.href)
  const verifiedAssets: string[] = []
  const missingAssets: string[] = []

  for (const assetUrl of runtimeAssets) {
    let hit = await findInSwCaches(cachesApi, scopePath, assetUrl)
    if (!hit) {
      try {
        const res = await doFetch(assetUrl)
        if (res.ok) {
          hit = await waitForCacheEntry(cachesApi, scopePath, assetUrl)
        }
      } catch {
        // ignore and record as missing
      }
    }
    if (hit) verifiedAssets.push(assetUrl)
    else missingAssets.push(assetUrl)
  }

  const runtimeVerified = shellCached && missingAssets.length === 0
  return {
    swActive: true,
    shellCached,
    verifiedAssets,
    missingAssets,
    ...(runtimeVerified ? {} : { reason: 'runtime-assets-unverified' })
  }
}

/**
 * Developer Docs 初回一括取得・バージョン分離キャッシュ・アトミック更新を管理するクラス。
 * - 不完全ダウンロード時はステージングキャッシュを破棄し、完了扱いにしない
 * - コミット済みポインタの切り替えでバージョン混在を防止
 * - Service Worker が無い独立 Layer 環境でもオンライン閲覧を継続し、オフライン準備完了を誤表示しない
 */
export class DocsOfflineSyncManager {
  private readonly scopePath: string
  private readonly scopeUrl: string
  private readonly dataRootUrl: string
  private readonly fetchFn: typeof fetch
  private readonly cachesApi: CacheStorage | undefined
  private readonly metaStore: DocsMetaStore
  private readonly verifyRuntime: (scopeUrl: string, cachesApi?: CacheStorage, fetchFn?: typeof fetch) => Promise<RuntimeOfflineVerification>
  private readonly concurrency: number

  private committed: CommittedDocsRecord | null = null
  private memoryAssets = new Map<string, string>()
  private memoryManifest: DocsManifest | null = null
  private abortController: AbortController | null = null

  constructor(env: DocsOfflineSyncEnv) {
    this.scopePath = normalizeScopePath(env.baseURL)
    const origin = env.origin ?? (typeof window !== 'undefined' ? window.location.origin : 'http://localhost')
    this.scopeUrl = new URL(this.scopePath, origin).href
    this.dataRootUrl = new URL('developer-docs/', this.scopeUrl).href
    this.fetchFn = env.fetch ?? globalThis.fetch.bind(globalThis)
    this.cachesApi = env.caches ?? (typeof caches !== 'undefined' ? caches : undefined)
    this.metaStore = env.metaStore ?? createIndexedDbMetaStore()
    this.verifyRuntime = env.verifyRuntimeOffline ?? defaultVerifyRuntimeOffline
    this.concurrency = Math.max(1, env.concurrency ?? 6)
  }

  /** アセット相対パスを完全 URL へ変換する。 */
  resolveAssetUrl(relativePath: string): string {
    return new URL(relativePath.replace(/^\//, ''), this.dataRootUrl).href
  }

  /** 進行中のダウンロードを中断する。 */
  abort(): void {
    this.abortController?.abort()
    this.abortController = null
  }

  /** 既にコミット済みの完全キャッシュがあれば読み込んで返す。 */
  async getCommittedRecord(): Promise<CommittedDocsRecord | null> {
    const record = await this.metaStore.get(this.scopePath).catch(() => null)
    if (!record || !this.cachesApi) return null
    const exists = await this.cachesApi.has(record.cacheName).catch(() => false)
    if (!exists) return null

    const cache = await this.cachesApi.open(record.cacheName)
    for (const assetPath of record.assetPaths) {
      const hit = await cache.match(this.resolveAssetUrl(assetPath))
      if (!hit) return null
    }
    this.committed = record
    return record
  }

  /** 初回同期・更新チェック・オフライン復元を実行する。 */
  async sync(onProgress?: (progress: DocsSyncProgress) => void): Promise<DocsSyncProgress> {
    this.abort()
    const controller = new AbortController()
    this.abortController = controller
    const signal = controller.signal

    const emit = (progress: DocsSyncProgress): DocsSyncProgress => {
      onProgress?.(progress)
      return progress
    }

    const existing = await this.getCommittedRecord()
    const activeVersion = existing
      ? {
          version: existing.version,
          commit: existing.commit,
          contentHash: existing.contentHash,
          generatedAt: existing.generatedAt
        }
      : undefined

    emit({
      phase: 'checking',
      completedAssets: 0,
      totalAssets: 0,
      bytesLoaded: 0,
      bytesTotal: 0,
      offlineReady: false,
      isOffline: false,
      activeVersion
    })

    // 1. manifest.json をネットワークから取得（オフライン・通信障害時は既存キャッシュへフォールバック）
    let manifest: DocsManifest | null = null
    let manifestError: string | undefined
    try {
      const manifestUrl = this.resolveAssetUrl('manifest.json')
      const res = await this.fetchFn(manifestUrl, { cache: 'no-store', signal })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} while loading manifest.json`)
      }
      const parsed = await res.json() as DocsManifest
      if (!parsed || parsed.schemaVersion !== 1 || !parsed.contentHash || !Array.isArray(parsed.assets)) {
        throw new Error('Invalid developer docs manifest format')
      }
      manifest = parsed
    } catch (error) {
      if (signal.aborted) {
        return emit({
          phase: existing ? 'online-only' : 'error',
          completedAssets: 0,
          totalAssets: 0,
          bytesLoaded: 0,
          bytesTotal: 0,
          offlineReady: false,
          isOffline: false,
          activeVersion,
          errorMessage: 'Download cancelled'
        })
      }
      manifestError = error instanceof Error ? error.message : 'Network error'
    }

    // オフライン時: 既存コミット済みキャッシュがあればそのまま閲覧可能
    if (!manifest) {
      if (existing) {
        const runtime = await this.verifyRuntime(this.scopeUrl, this.cachesApi, this.fetchFn).catch(
          (): RuntimeOfflineVerification => ({
            swActive: false,
            shellCached: false,
            verifiedAssets: [],
            missingAssets: [],
            reason: 'no-service-worker'
          })
        )
        const offlineReady = runtime.swActive && runtime.shellCached && runtime.missingAssets.length === 0
        return emit({
          phase: offlineReady ? 'offline-ready' : 'online-only',
          completedAssets: existing.assetPaths.length,
          totalAssets: existing.assetPaths.length,
          bytesLoaded: existing.totalBytes,
          bytesTotal: existing.totalBytes,
          offlineReady,
          isOffline: true,
          offlineUnavailableReason: offlineReady ? undefined : runtime.reason,
          activeVersion
        })
      }

      return emit({
        phase: 'error',
        completedAssets: 0,
        totalAssets: 0,
        bytesLoaded: 0,
        bytesTotal: 0,
        offlineReady: false,
        isOffline: true,
        errorMessage: manifestError ?? 'Failed to fetch developer docs manifest'
      })
    }

    // 2. 既に同一 contentHash が完全保存済みなら再ダウンロード不要
    if (existing && existing.contentHash === manifest.contentHash) {
      emit({
        phase: 'verifying-runtime',
        completedAssets: manifest.assets.length,
        totalAssets: manifest.assets.length,
        bytesLoaded: manifest.totalBytes,
        bytesTotal: manifest.totalBytes,
        offlineReady: false,
        isOffline: false,
        activeVersion
      })

      const runtime = await this.verifyRuntime(this.scopeUrl, this.cachesApi, this.fetchFn)
      const offlineReady = runtime.swActive && runtime.shellCached && runtime.missingAssets.length === 0
      await this.pruneOutdatedCaches(existing.cacheName)
      return emit({
        phase: offlineReady ? 'offline-ready' : 'online-only',
        completedAssets: manifest.assets.length,
        totalAssets: manifest.assets.length,
        bytesLoaded: manifest.totalBytes,
        bytesTotal: manifest.totalBytes,
        offlineReady,
        isOffline: false,
        offlineUnavailableReason: offlineReady ? undefined : runtime.reason,
        activeVersion
      })
    }

    // 3. 新規または更新版をステージングキャッシュ（またはメモリ）へ一括ダウンロード
    const isUpdate = Boolean(existing)
    const phaseWhileDownloading = isUpdate ? 'updating' : 'downloading'
    const totalAssets = manifest.assets.length
    const bytesTotal = manifest.totalBytes
    let completedAssets = 0
    let bytesLoaded = 0

    emit({
      phase: phaseWhileDownloading,
      completedAssets: 0,
      totalAssets,
      bytesLoaded: 0,
      bytesTotal,
      offlineReady: false,
      isOffline: false,
      activeVersion
    })

    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const stagingName = docsStagingCacheName(this.scopePath, manifest.contentHash, nonce)
    const targetCacheName = docsCommittedCacheName(this.scopePath, manifest.contentHash)
    const downloadedPayloads = new Map<string, string>()

    const batchController = new AbortController()
    const relayAbort = (): void => {
      batchController.abort()
    }
    if (signal.aborted) {
      batchController.abort()
    } else {
      signal.addEventListener('abort', relayAbort, { once: true })
    }
    let workers: Promise<void>[] = []

    try {
      const stagingCache = this.cachesApi ? await this.cachesApi.open(stagingName) : undefined
      const queue = manifest.assets.slice()

      const worker = async (): Promise<void> => {
        while (queue.length > 0) {
          if (batchController.signal.aborted) throw new Error('Download aborted')
          const asset = queue.shift()
          if (!asset) break
          try {
            await this.downloadAsset(asset, stagingCache, downloadedPayloads, batchController.signal)
          } catch (err) {
            batchController.abort()
            throw err
          }
          if (batchController.signal.aborted) return
          completedAssets++
          bytesLoaded += asset.bytes
          emit({
            phase: phaseWhileDownloading,
            completedAssets,
            totalAssets,
            bytesLoaded,
            bytesTotal,
            currentAsset: asset.path,
            offlineReady: false,
            isOffline: false,
            activeVersion
          })
        }
      }

      workers = Array.from({ length: Math.min(this.concurrency, Math.max(1, totalAssets)) }, () => worker())
      await Promise.all(workers)

      if (batchController.signal.aborted) throw new Error('Download aborted')

      // 全アセットを本番バージョンキャッシュへ確定書き込み（ステージングから検証コピー）
      if (this.cachesApi && stagingCache) {
        const finalCache = await this.cachesApi.open(targetCacheName)
        for (const asset of manifest.assets) {
          const assetUrl = this.resolveAssetUrl(asset.path)
          const stagedResponse = await stagingCache.match(assetUrl)
          if (!stagedResponse) {
            throw new Error(`Missing staged asset: ${asset.path}`)
          }
          await finalCache.put(assetUrl, stagedResponse.clone())
        }

        // 念のため本番キャッシュに全ファイルが揃ったことを確認してからコミットポインタを更新
        for (const asset of manifest.assets) {
          const verified = await finalCache.match(this.resolveAssetUrl(asset.path))
          if (!verified) {
            throw new Error(`Verification failed for committed asset: ${asset.path}`)
          }
        }

        const record: CommittedDocsRecord = {
          scope: this.scopePath,
          version: manifest.version,
          commit: manifest.commit,
          generatedAt: manifest.generatedAt,
          contentHash: manifest.contentHash,
          cacheName: targetCacheName,
          assetPaths: manifest.assets.map(a => a.path),
          totalBytes: manifest.totalBytes,
          committedAt: Date.now()
        }

        await this.metaStore.set(record)
        this.committed = record
        this.memoryManifest = manifest
        this.memoryAssets = downloadedPayloads

        // ステージングおよび旧バージョンキャッシュを削除（自スコープ接頭辞のみ対象）
        await this.cachesApi.delete(stagingName).catch(() => {})
        await this.pruneOutdatedCaches(targetCacheName)
      } else {
        // Cache API 非対応環境: オンライン閲覧用のメモリ展開のみ（オフライン準備完了にはしない）
        this.memoryManifest = manifest
        this.memoryAssets = downloadedPayloads
      }

      const nextActiveVersion = {
        version: manifest.version,
        commit: manifest.commit,
        contentHash: manifest.contentHash,
        generatedAt: manifest.generatedAt
      }

      // 4. 再起動後のオフライン閲覧に必要な SW・アプリシェル HTML・JS/CSS の保存確認
      emit({
        phase: 'verifying-runtime',
        completedAssets: totalAssets,
        totalAssets,
        bytesLoaded: bytesTotal,
        bytesTotal,
        offlineReady: false,
        isOffline: false,
        activeVersion: nextActiveVersion
      })

      const runtime = await this.verifyRuntime(this.scopeUrl, this.cachesApi, this.fetchFn)
      const offlineReady = Boolean(this.cachesApi) && runtime.swActive && runtime.shellCached && runtime.missingAssets.length === 0

      return emit({
        phase: offlineReady ? 'offline-ready' : 'online-only',
        completedAssets: totalAssets,
        totalAssets,
        bytesLoaded: bytesTotal,
        bytesTotal,
        offlineReady,
        isOffline: false,
        offlineUnavailableReason: offlineReady ? undefined : (this.cachesApi ? runtime.reason : 'cache-api-unavailable'),
        activeVersion: nextActiveVersion
      })
    } catch (error) {
      // 他の並列ワーカーを即座に停止させ、全ワーカーの終了を待ってからクリーンアップ・エラー通知を行う
      batchController.abort()
      if (workers.length > 0) {
        await Promise.allSettled(workers)
      }

      // 中断・失敗時は不完全なステージングキャッシュおよび未コミット版を即座に破棄し、既存版を保護する
      if (this.cachesApi) {
        await this.cachesApi.delete(stagingName).catch(() => {})
        if (!existing || existing.cacheName !== targetCacheName) {
          await this.cachesApi.delete(targetCacheName).catch(() => {})
        }
      }

      const message = error instanceof Error ? error.message : 'Download failed'
      return emit({
        phase: 'error',
        completedAssets,
        totalAssets,
        bytesLoaded,
        bytesTotal,
        offlineReady: false,
        isOffline: false,
        activeVersion,
        errorMessage: message
      })
    } finally {
      signal.removeEventListener('abort', relayAbort)
      if (this.abortController === controller) {
        this.abortController = null
      }
    }
  }

  private async downloadAsset(
    asset: DocsManifestAsset,
    stagingCache: Cache | undefined,
    memoryMap: Map<string, string>,
    signal: AbortSignal
  ): Promise<void> {
    const assetUrl = this.resolveAssetUrl(asset.path)
    const response = await this.fetchFn(assetUrl, { cache: 'no-store', signal })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while downloading ${asset.path}`)
    }
    const text = await response.text()
    if (signal.aborted) {
      throw new Error('Download aborted')
    }
    // JSON として破損していないことを検証してからステージングへ保存
    JSON.parse(text)
    memoryMap.set(asset.path, text)

    if (stagingCache) {
      await stagingCache.put(
        assetUrl,
        new Response(text, {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8' }
        })
      )
    }
  }

  /** 自スコープの旧 docs キャッシュのみを削除し、OS キャッシュや他スコープ・他アプリを保持する。 */
  async pruneOutdatedCaches(keepCacheName: string): Promise<void> {
    if (!this.cachesApi) return
    const prefix = docsCachePrefixForScope(this.scopePath)
    const names = await this.cachesApi.keys().catch(() => [])
    await Promise.all(
      names
        .filter(name => name.startsWith(prefix) && name !== keepCacheName)
        .map(name => this.cachesApi?.delete(name).catch(() => {}))
    )
  }

  private resolveVersionedPath(subPath: string): string {
    const hash = this.committed?.contentHash ?? this.memoryManifest?.contentHash
    if (!hash) {
      throw new Error('Developer docs bundle is not loaded')
    }
    return `v/${hash}/${subPath.replace(/^\//, '')}`
  }

  private async readJsonAsset<T>(subPath: string): Promise<T> {
    const relativePath = this.resolveVersionedPath(subPath)
    const mem = this.memoryAssets.get(relativePath)
    if (mem !== undefined) {
      return JSON.parse(mem) as T
    }

    if (this.committed && this.cachesApi) {
      const cache = await this.cachesApi.open(this.committed.cacheName)
      const hit = await cache.match(this.resolveAssetUrl(relativePath))
      if (hit) {
        const text = await hit.text()
        this.memoryAssets.set(relativePath, text)
        return JSON.parse(text) as T
      }
    }

    throw new Error(`Developer docs asset not found in cache: ${relativePath}`)
  }

  /** カタログを読み込む。 */
  async loadCatalog(): Promise<DocsCatalog> {
    return this.readJsonAsset<DocsCatalog>('catalog.json')
  }

  /** API リファレンスデータを読み込む。 */
  async loadApiBundle(): Promise<DocsApiBundle> {
    return this.readJsonAsset<DocsApiBundle>('api.json')
  }

  /** 指定言語の検索インデックスを読み込む。 */
  async loadSearchIndex(locale: DocsLocale): Promise<DocsSearchIndex> {
    return this.readJsonAsset<DocsSearchIndex>(`search-${locale}.json`)
  }

  /** 指定言語・ページ ID のページデータを読み込む。 */
  async loadPage(locale: DocsLocale, pageId: string): Promise<DocsPage | null> {
    const cleanId = pageId.replace(/^\/+|\/+$/g, '')
    if (!cleanId) return null
    try {
      return await this.readJsonAsset<DocsPage>(`pages/${locale}/${cleanId}.json`)
    } catch {
      return null
    }
  }
}
