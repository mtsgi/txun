import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DEFAULT_MOUNT_ID, useFileSystemStore } from '../../layers/core/app/stores/filesystem'
import type { FileRef, FileSystemChange } from '../../layers/core/app/stores/filesystem'
import type { ExternalMountRecord, InternalDriveRecord } from '../../layers/core/app/utils/filesystem-storage'
import { getFileVersion } from '../../layers/core/app/utils/filesystem-version'
import { resolveFsPath } from '../../layers/core/app/utils/filesystem-path'

const storage = vi.hoisted(() => ({
  openOpfsNamespace: vi.fn(),
  loadExternalMounts: vi.fn(),
  saveExternalMount: vi.fn(),
  deleteExternalMount: vi.fn(),
  loadInternalDrives: vi.fn(),
  loadInternalDrive: vi.fn(),
  saveInternalDrive: vi.fn(),
  deleteInternalDrive: vi.fn(),
  registerInitialPersistRequest: vi.fn()
}))

vi.mock('../../layers/core/app/utils/filesystem-storage', async importOriginal => ({
  ...await importOriginal<typeof import('../../layers/core/app/utils/filesystem-storage')>(),
  ...storage
}))

class MemoryFile {
  readonly kind = 'file'
  bytes: BlobPart[] = []
  writeError?: DOMException

  constructor(readonly name: string) {}

  async isSameEntry(other: unknown) { return this === other }
  async getFile() { return new File(this.bytes, this.name, { lastModified: 10 }) }

  async createWritable() {
    const staged: BlobPart[] = []
    return new WritableStream<BlobPart>({
      write: (chunk) => { staged.push(chunk) },
      close: () => {
        if (this.writeError) throw this.writeError
        this.bytes = staged
      }
    })
  }
}

class MemoryDirectory {
  readonly kind = 'directory'
  readonly children = new Map<string, MemoryDirectory | MemoryFile>()
  permission: 'granted' | 'denied' = 'granted'

  constructor(readonly name: string) {}

  async isSameEntry(other: unknown) { return this === other }
  async queryPermission() { return this.permission }
  async* entries() { yield* this.children.entries() }

  async resolve(other: MemoryDirectory | MemoryFile): Promise<string[] | null> {
    if (this === other) return []
    for (const [name, child] of this.children) {
      if (child === other) return [name]
      if (child instanceof MemoryDirectory) {
        const found = await child.resolve(other)
        if (found) return [name, ...found]
      }
    }
    return null
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const child = this.children.get(name)
    if (child instanceof MemoryDirectory) throw new DOMException(name, 'TypeMismatchError')
    if (child) return child
    if (!options?.create) throw new DOMException(name, 'NotFoundError')
    const file = new MemoryFile(name)
    this.children.set(name, file)
    return file
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const child = this.children.get(name)
    if (child instanceof MemoryFile) throw new DOMException(name, 'TypeMismatchError')
    if (child) return child
    if (!options?.create) throw new DOMException(name, 'NotFoundError')
    const folder = new MemoryDirectory(name)
    this.children.set(name, folder)
    return folder
  }

  async removeEntry(name: string) {
    if (!this.children.delete(name)) throw new DOMException(name, 'NotFoundError')
  }
}

const ref = (mountId: string, path = '/'): FileRef => ({ mountId, path })
const standard = (path = '/'): FileRef => ref(DEFAULT_MOUNT_ID, path)

describe('useFileSystemStore', () => {
  let namespace: MemoryDirectory
  let catalog: Map<string, InternalDriveRecord>
  let external: Map<string, ExternalMountRecord>
  let persist: ReturnType<typeof vi.fn>
  let persistAttempted: boolean

  function registerExternal(id: string, handle = new MemoryDirectory(id)) {
    external.set(id, { id, name: handle.name, handle: handle as unknown as ExternalMountRecord['handle'], createdAt: 0, updatedAt: 0 })
    return handle
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    namespace = new MemoryDirectory('txunos-filesystem')
    catalog = new Map()
    external = new Map()
    persist = vi.fn().mockResolvedValue(false)
    persistAttempted = false
    vi.stubGlobal('navigator', { storage: { getDirectory: vi.fn(), persist } })
    vi.stubGlobal('indexedDB', {})
    storage.openOpfsNamespace.mockReset().mockResolvedValue(namespace)
    storage.loadExternalMounts.mockImplementation(async () => [...external.values()])
    storage.deleteExternalMount.mockImplementation(async (id: string) => {
      external.delete(id)
    })
    storage.loadInternalDrives.mockImplementation(async () => [...catalog.values()])
    storage.loadInternalDrive.mockImplementation(async (id: string) => catalog.get(id))
    storage.saveInternalDrive.mockImplementation(async (record: InternalDriveRecord) => {
      catalog.set(record.id, record)
    })
    storage.deleteInternalDrive.mockImplementation(async (id: string) => {
      catalog.delete(id)
    })
    storage.registerInitialPersistRequest.mockImplementation(async () => {
      if (persistAttempted) return false
      persistAttempted = true
      return true
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('starts empty, and resolves paths from the current directory', () => {
    expect(useFileSystemStore().mounts).toEqual([])
    expect(resolveFsPath('/home/user', '../docs/file.txt')).toBe('/home/docs/file.txt')
  })

  it('rejects a stale conditional write even when metadata is unchanged and identifies successful writes', async () => {
    const fs = useFileSystemStore()
    await fs.restoreMounts()
    const target = standard('/notes.txt')
    const changes: FileSystemChange[] = []
    fs.subscribe(change => changes.push(change))
    await fs.writeTextFile(target, 'first')
    const initial = await getFileVersion(await fs.readFileBlob(target))
    await fs.writeTextFile(target, 'other', { overwrite: true })
    await expect(fs.writeTextFile(target, 'third', { expectedVersion: initial, overwrite: true })).rejects.toHaveProperty('code', 'FILE_CHANGED')
    expect(await fs.readTextFile(target)).toBe('other')
    const current = await getFileVersion(await fs.readFileBlob(target))
    await fs.writeTextFile(target, 'third', { expectedVersion: current, overwrite: true, writeId: 'editor-save' })
    expect(changes.at(-1)).toEqual({ target, kind: 'update', writeId: 'editor-save' })
  })

  it('coalesces first initialization, restores stable IDs and names, and does not recreate standard folders', async () => {
    const store = useFileSystemStore()
    await Promise.all([store.restoreMounts(), store.restoreMounts()])
    expect(storage.openOpfsNamespace).toHaveBeenCalledTimes(1)
    expect(store.isOpfsSupported).toBe(true)
    expect(store.isExternalSupported).toBe(false)
    expect(persist).toHaveBeenCalledTimes(1)
    expect((await store.listDirectory(standard())).map(item => item.name))
      .toEqual(['Documents', 'Downloads', 'Music', 'Pictures', 'Videos'])
    await store.deleteEntry(standard('/Documents'))
    await store.renameDrive(DEFAULT_MOUNT_ID, 'Renamed standard')
    await expect(store.removeMount(DEFAULT_MOUNT_ID)).rejects.toMatchObject({ code: 'INVALID_PATH' })
    const created = await store.createDrive('Additional')
    expect(await store.listDirectory(ref(created.id))).toEqual([])
    await store.writeTextFile(ref(created.id, '/notes'), 'retained')
    await store.renameDrive(created.id, 'Renamed additional')

    const reloaded = useFileSystemStore(createPinia())
    await reloaded.restoreMounts()
    expect(reloaded.mounts.map(({ id, name }) => [id, name])).toEqual([
      [DEFAULT_MOUNT_ID, 'Renamed standard'], [created.id, 'Renamed additional']
    ])
    expect(await reloaded.exists(standard('/Documents'))).toBe(false)
    expect(await reloaded.readTextFile(ref(created.id, '/notes'))).toBe('retained')
    expect(persist).toHaveBeenCalledTimes(1)
    await reloaded.removeMount(created.id)
    await expect(reloaded.exists(ref(created.id))).rejects.toMatchObject({ code: 'NO_MOUNT' })
  })

  it('restores external handles independently and unmounts without deleting their data', async () => {
    vi.stubGlobal('navigator', {})
    const handle = registerExternal('old-external')
    const file = await handle.getFileHandle('saved.txt', { create: true })
    file.bytes = ['external data']
    const store = useFileSystemStore()
    await store.restoreMounts()
    expect(store.isOpfsSupported).toBe(false)
    expect(store.isRestored).toBe(true)
    await expect(store.addMount()).rejects.toMatchObject({ code: 'UNSUPPORTED' })
    expect(await store.readTextFile(ref('old-external', '/saved.txt'))).toBe('external data')
    handle.permission = 'denied'
    await expect(store.exists(ref('old-external'))).rejects.toMatchObject({ code: 'PERMISSION_DENIED' })
    await store.removeMount('old-external')
    expect(await (await file.getFile()).text()).toBe('external data')
  })

  it.each([
    ['internal', 'internal'],
    ['internal', 'external'],
    ['external', 'internal'],
    ['external', 'external']
  ])('copies and moves across %s and %s drives', async (fromType, toType) => {
    registerExternal('first-external')
    registerExternal('second-external')
    const store = useFileSystemStore()
    await store.restoreMounts()
    const other = await store.createDrive('Other')
    const from = ref(fromType === 'internal' ? DEFAULT_MOUNT_ID : 'first-external', '/src')
    const to = ref(toType === 'internal' ? other.id : 'second-external', '/dst')
    await store.mkdir(from)
    const sourceFile = { ...from, path: '/src/file' }
    await store.writeTextFile(sourceFile, 'contents')
    await store.copy(from, to)
    expect(await store.readTextFile({ ...to, path: '/dst/file' })).toBe('contents')
    await expect(store.move(from, to)).rejects.toMatchObject({ code: 'ALREADY_EXISTS' })
    expect(await store.exists(sourceFile)).toBe(true)
    await store.writeTextFile({ ...to, path: '/dst/extra' }, 'keep')
    const changes: FileSystemChange[] = []
    const unsubscribe = store.subscribe((change) => {
      changes.push(change)
    })
    await store.move(from, to, { overwrite: true })
    unsubscribe()
    expect(await store.exists(from)).toBe(false)
    expect(await store.readTextFile({ ...to, path: '/dst/extra' })).toBe('keep')
    expect(changes).toContainEqual({ kind: 'move', source: from, target: to })
  })

  it('preserves source and existing destination on write failure, cancellation and type conflicts', async () => {
    const externalDrive = registerExternal('write-destination')
    const destination = ref('write-destination', '/note.txt')
    const destinationFile = await externalDrive.getFileHandle('note.txt', { create: true })
    destinationFile.bytes = ['old']
    destinationFile.writeError = new DOMException('Quota', 'QuotaExceededError')

    const store = useFileSystemStore()
    await store.restoreMounts()
    const source = standard('/note.txt')
    await store.writeTextFile(source, 'new')
    await store.touch(source)
    await expect(store.move(source, destination, { overwrite: true })).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' })
    expect(await store.readTextFile(source)).toBe('new')
    expect(await store.readTextFile(destination)).toBe('old')

    await expect(store.move(source, destination, { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: 'CANCELLED' })
    await store.mkdir(ref('write-destination', '/folder'))
    await expect(store.move(source, ref('write-destination', '/folder'), { overwrite: true }))
      .rejects.toMatchObject({ code: 'TYPE_CONFLICT' })
    expect(await store.readTextFile(source)).toBe('new')
  })

  it('rejects roots and physical descendants reached through another external mount', async () => {
    const outer = registerExternal('outer')
    const project = await outer.getDirectoryHandle('project', { create: true })
    registerExternal('nested', await project.getDirectoryHandle('child', { create: true }))
    const store = useFileSystemStore()
    await store.restoreMounts()
    await expect(store.deleteEntry(standard(), true)).rejects.toMatchObject({ code: 'INVALID_PATH' })
    await expect(store.copy(ref('outer', '/project'), ref('nested', '/new/child')))
      .rejects.toMatchObject({ code: 'INVALID_PATH' })
    expect(await store.exists(ref('nested', '/new'))).toBe(false)
  })

  it('serializes new-file writes against one another', async () => {
    const store = useFileSystemStore()
    await store.restoreMounts()
    const target = standard('/name with spaces .txt')
    const writes = await Promise.allSettled([store.writeTextFile(target, 'first'), store.writeTextFile(target, 'second')])
    expect(writes[0]?.status).toBe('fulfilled')
    expect(writes[1]).toMatchObject({ status: 'rejected', reason: { code: 'ALREADY_EXISTS' } })
    expect(await store.readTextFile(target)).toBe('first')
  })
})
