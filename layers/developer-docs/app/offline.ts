import type { DocsBundle, DocsManifest } from '../generated/viewer/types'

interface SavedBundle {
  digest: string
  data: DocsBundle
}

const storeName = 'editions'
const recordKey = 'complete-v2'
const legacyRecordKey = 'complete'

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function openStore(scope: URL): Promise<IDBDatabase> {
  const request = indexedDB.open(`txun-developer-docs:${scope.pathname}`, 1)
  request.onupgradeneeded = () => request.result.createObjectStore(storeName)
  return requestResult(request)
}

/** 最後にコミットされた全言語の文書を取得する。 */
export async function readSavedDocs(scope: URL): Promise<SavedBundle | undefined> {
  const db = await openStore(scope)
  try {
    const store = db.transaction(storeName).objectStore(storeName)
    const [saved, legacy]: Array<SavedBundle | undefined> = await Promise.all([
      requestResult(store.get(recordKey)),
      requestResult(store.get(legacyRecordKey))
    ])
    if (saved?.data.schema === 2) return saved
    return legacy?.data.schema === 1 ? legacy : undefined
  } finally {
    db.close()
  }
}

/** 一つのトランザクションで全言語の文書を置き換える。 */
export async function saveDocs(scope: URL, bundle: SavedBundle): Promise<void> {
  const db = await openStore(scope)
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      transaction.objectStore(storeName).put(bundle, recordKey)
    })
  } finally {
    db.close()
  }
}

async function requestDocs(scope: URL, path: string): Promise<Response> {
  const url = new URL(`developer-docs/${path}`, scope)
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(60000), redirect: 'error' })
  if (!response.ok) throw new Error(`Documentation request failed: ${response.status}`)
  return response
}

/** 最新の目録を取得する。拡張子なしの URL はシェルのアセットキャッシュを経由しない。 */
export async function readDocsManifest(scope: URL): Promise<DocsManifest> {
  const manifest: DocsManifest = await (await requestDocs(scope, 'manifest')).json()
  if (manifest.schema !== 1 || !/^[a-f0-9]{64}$/.test(manifest.digest) || !Number.isSafeInteger(manifest.bytes) || manifest.bytes <= 0) {
    throw new Error('Invalid documentation manifest')
  }
  return manifest
}

/** 取得した完全なバンドルを検証し、本文とインデックスを同じバージョンとして返す。 */
export async function downloadDocs(scope: URL, manifest: DocsManifest, onProgress: (percent: number) => void): Promise<SavedBundle> {
  const response = await requestDocs(scope, manifest.digest)
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Empty documentation response')
  let received = 0
  const bytes = new Uint8Array(manifest.bytes)
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value.length > bytes.length - received) throw new Error('Unexpected documentation size')
      bytes.set(value, received)
      received += value.length
      onProgress(Math.min(99, Math.round(received / manifest.bytes * 100)))
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  if (received !== manifest.bytes) throw new Error('Incomplete documentation')
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('')
  if (digest !== manifest.digest) throw new Error('Invalid documentation digest')
  const data: DocsBundle = JSON.parse(new TextDecoder().decode(bytes))
  if (data.schema !== 2 || !data.api || typeof data.api !== 'object' || !Array.isArray(data.editions?.ja?.pages) || !Array.isArray(data.editions?.en?.pages)
    || typeof data.editions.ja.search !== 'string' || typeof data.editions.en.search !== 'string') {
    throw new Error('Invalid documentation bundle')
  }
  return { digest, data }
}
