import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { useFileSystemStore, useNuxtApp } from '#imports'
import type { FileSystemMount } from '../../layers/core/app/stores/filesystem'
import GitViewer from '../../layers/git-viewer/app/components/apps/GitViewer.vue'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function createMount(id: string, name: string): FileSystemMount {
  const now = Date.now()
  return {
    id,
    name,
    permission: 'granted',
    createdAt: now,
    updatedAt: now
  }
}

interface GitViewerExposedVm {
  availableRepos: { name: string, path: string, mountId: string }[]
  currentMountId: string
  branch: string
  remoteUrl: string | null
  isRepoValid: boolean
  isLoading: boolean
}

function getFileSystemStore(): ReturnType<typeof useFileSystemStore> {
  let store!: ReturnType<typeof useFileSystemStore>
  useNuxtApp().runWithContext(() => {
    store = useFileSystemStore()
  })
  return store
}

describe('GitViewer async discovery and mount switching', () => {
  const mountedWrappers: Array<{ unmount: () => void }> = []

  beforeEach(() => {
    const store = getFileSystemStore()
    store.mounts = []
    store.activeMountId = null
    store.isRestored = false
  })

  afterEach(() => {
    while (mountedWrappers.length > 0) {
      mountedWrappers.pop()?.unmount()
    }
    vi.restoreAllMocks()
    const store = getFileSystemStore()
    store.mounts = []
    store.activeMountId = null
    store.isRestored = false
  })

  async function mountGitViewer() {
    const wrapper = await mountSuspended(GitViewer, {
      props: {
        windowId: 'test-git-viewer'
      }
    })
    mountedWrappers.push(wrapper)
    return wrapper
  }

  it('scans mounts concurrently with Promise.all and isolates individual mount errors', async () => {
    const store = getFileSystemStore()
    store.mounts = [
      createMount('mount-a', 'Repo A'),
      createMount('mount-fail', 'Broken Mount'),
      createMount('mount-b', 'Repo B')
    ]

    vi.spyOn(store, 'restoreMounts').mockResolvedValue(undefined)

    const deferredA = createDeferred<boolean>()
    const deferredFail = createDeferred<boolean>()
    const deferredB = createDeferred<boolean>()
    const startedMounts: string[] = []

    vi.spyOn(store, 'exists').mockImplementation(async (path, mountId) => {
      if (path === '/.git' && mountId) {
        startedMounts.push(mountId)
        if (mountId === 'mount-a') return await deferredA.promise
        if (mountId === 'mount-fail') return await deferredFail.promise
        if (mountId === 'mount-b') return await deferredB.promise
      }
      return false
    })

    const wrapper = await mountGitViewer()
    await flushPromises()

    // All three mounts should be checked concurrently before any settles
    expect(startedMounts).toEqual(['mount-a', 'mount-fail', 'mount-b'])

    deferredFail.reject(new Error('Permission denied'))
    deferredB.resolve(true)
    deferredA.resolve(true)
    await flushPromises()

    const vm = wrapper.vm as unknown as GitViewerExposedVm
    expect(vm.availableRepos).toEqual([
      { name: 'Repo A', path: '/', mountId: 'mount-a' },
      { name: 'Repo B', path: '/', mountId: 'mount-b' }
    ])
  })

  it('snapshots the mount list at scan start so mid-scan mutations do not corrupt results', async () => {
    const store = getFileSystemStore()
    const mountA = createMount('mount-a', 'Repo A')
    const mountB = createMount('mount-b', 'Repo B')
    store.mounts = [mountA, mountB]

    vi.spyOn(store, 'restoreMounts').mockResolvedValue(undefined)

    const deferredA = createDeferred<boolean>()
    const deferredB = createDeferred<boolean>()
    const checkedMounts: string[] = []

    vi.spyOn(store, 'exists').mockImplementation(async (path, mountId) => {
      if (path === '/.git' && mountId) {
        checkedMounts.push(mountId)
        if (mountId === 'mount-a') return await deferredA.promise
        if (mountId === 'mount-b') return await deferredB.promise
      }
      return false
    })

    const wrapper = await mountGitViewer()
    await flushPromises()

    // Mutate mounts list and entry name while scan is still in flight
    mountA.name = 'Renamed Mid-Scan'
    store.mounts.splice(1, 1)
    store.mounts.push(createMount('mount-c', 'Added Mid-Scan'))

    deferredA.resolve(true)
    deferredB.resolve(true)
    await flushPromises()

    const vm = wrapper.vm as unknown as GitViewerExposedVm
    expect(checkedMounts).toEqual(['mount-a', 'mount-b'])
    expect(vm.availableRepos).toEqual([
      { name: 'Repo A', path: '/', mountId: 'mount-a' },
      { name: 'Repo B', path: '/', mountId: 'mount-b' }
    ])
  })

  it('prevents stale scan results from overwriting newer scan results', async () => {
    const store = getFileSystemStore()
    store.mounts = [createMount('mount-slow', 'Slow Repo')]

    vi.spyOn(store, 'restoreMounts').mockResolvedValue(undefined)

    const slowScanDeferred = createDeferred<boolean>()

    vi.spyOn(store, 'exists').mockImplementation(async (path, mountId) => {
      if (path !== '/.git') return false
      if (mountId === 'mount-slow') return await slowScanDeferred.promise
      if (mountId === 'mount-fast') return true
      if (mountId === 'mount-non-git') return false
      return false
    })

    const wrapper = await mountGitViewer()
    await flushPromises()

    // Trigger a newer scan via active mount switch while the first scan is still pending
    store.mounts = [
      createMount('mount-fast', 'Fast Repo'),
      createMount('mount-non-git', 'Plain Dir')
    ]
    store.activeMountId = 'mount-non-git'
    await flushPromises()

    const vm = wrapper.vm as unknown as GitViewerExposedVm
    expect(vm.availableRepos).toEqual([
      { name: 'Fast Repo', path: '/', mountId: 'mount-fast' }
    ])

    // Resolve the older scan after the newer scan has already completed
    slowScanDeferred.resolve(true)
    await flushPromises()

    expect(vm.availableRepos).toEqual([
      { name: 'Fast Repo', path: '/', mountId: 'mount-fast' }
    ])
  })

  it('prevents stale repository loads from overwriting state after switching mounts', async () => {
    const store = getFileSystemStore()
    store.mounts = [
      createMount('repo-a', 'Repo A'),
      createMount('repo-b', 'Repo B')
    ]

    vi.spyOn(store, 'restoreMounts').mockResolvedValue(undefined)
    vi.spyOn(store, 'listDirectory').mockResolvedValue([])

    const headADeferred = createDeferred<string>()

    vi.spyOn(store, 'exists').mockImplementation(async (path, mountId) => {
      if (mountId !== 'repo-a' && mountId !== 'repo-b') return false
      return path === '/.git' || path === '/.git/HEAD' || path === '/.git/config'
    })

    vi.spyOn(store, 'readTextFile').mockImplementation(async (path, mountId) => {
      if (path === '/.git/HEAD') {
        if (mountId === 'repo-a') return await headADeferred.promise
        if (mountId === 'repo-b') return 'ref: refs/heads/branch-b\n'
      }
      if (path === '/.git/config') {
        if (mountId === 'repo-a') return '[remote "origin"]\n\turl = https://example.com/repo-a.git\n'
        if (mountId === 'repo-b') return '[remote "origin"]\n\turl = https://example.com/repo-b.git\n'
      }
      throw new Error(`Unexpected file read: ${mountId}:${path}`)
    })

    const wrapper = await mountGitViewer()
    await flushPromises()

    // Start loading repo-a (pauses on /.git/HEAD)
    store.activeMountId = 'repo-a'
    await flushPromises()

    const vm = wrapper.vm as unknown as GitViewerExposedVm
    expect(vm.isLoading).toBe(true)

    // Switch to repo-b before repo-a finishes
    store.activeMountId = 'repo-b'
    await flushPromises()

    expect(vm.isRepoValid).toBe(true)
    expect(vm.currentMountId).toBe('repo-b')
    expect(vm.branch).toBe('branch-b')
    expect(vm.remoteUrl).toBe('https://example.com/repo-b.git')
    expect(vm.isLoading).toBe(false)

    // Resolving stale repo-a load must not overwrite repo-b state
    headADeferred.resolve('ref: refs/heads/branch-a\n')
    await flushPromises()

    expect(vm.isRepoValid).toBe(true)
    expect(vm.currentMountId).toBe('repo-b')
    expect(vm.branch).toBe('branch-b')
    expect(vm.remoteUrl).toBe('https://example.com/repo-b.git')
    expect(vm.isLoading).toBe(false)
  })

  it('aborts an in-flight mount-switch load when switching to a non-git mount', async () => {
    const store = getFileSystemStore()
    store.mounts = [
      createMount('repo-a', 'Repo A'),
      createMount('plain-dir', 'Plain Dir')
    ]

    vi.spyOn(store, 'restoreMounts').mockResolvedValue(undefined)
    vi.spyOn(store, 'listDirectory').mockResolvedValue([])

    const headADeferred = createDeferred<string>()

    vi.spyOn(store, 'exists').mockImplementation(async (path, mountId) => {
      if (mountId === 'repo-a') {
        return path === '/.git' || path === '/.git/HEAD'
      }
      return false
    })

    vi.spyOn(store, 'readTextFile').mockImplementation(async (path, mountId) => {
      if (mountId === 'repo-a' && path === '/.git/HEAD') {
        return await headADeferred.promise
      }
      throw new Error(`Unexpected file read: ${mountId}:${path}`)
    })

    const wrapper = await mountGitViewer()
    await flushPromises()

    // Start loading repo-a, then switch to a non-git mount before repo-a resolves
    store.activeMountId = 'repo-a'
    await flushPromises()

    const vm = wrapper.vm as unknown as GitViewerExposedVm
    expect(vm.isLoading).toBe(true)

    store.activeMountId = 'plain-dir'
    await flushPromises()

    expect(vm.isLoading).toBe(false)

    headADeferred.resolve('ref: refs/heads/stale-branch\n')
    await flushPromises()

    expect(vm.isRepoValid).toBe(false)
    expect(vm.currentMountId).toBe('')
    expect(vm.isLoading).toBe(false)
  })

  it('does not update state after component unmount for pending scan or repository load', async () => {
    const store = getFileSystemStore()
    store.mounts = [createMount('repo-a', 'Repo A')]

    vi.spyOn(store, 'restoreMounts').mockResolvedValue(undefined)

    const scanDeferred = createDeferred<boolean>()
    vi.spyOn(store, 'exists').mockImplementation(async (path, mountId) => {
      if (path === '/.git' && mountId === 'repo-a') {
        return await scanDeferred.promise
      }
      return false
    })

    const scanWrapper = await mountGitViewer()
    await flushPromises()

    const scanVm = scanWrapper.vm as unknown as GitViewerExposedVm
    scanWrapper.unmount()
    mountedWrappers.pop()

    scanDeferred.resolve(true)
    await flushPromises()

    expect(scanVm.availableRepos).toEqual([])

    // Also verify unmount during an in-flight loadRepository
    vi.restoreAllMocks()
    store.mounts = [createMount('repo-b', 'Repo B')]
    store.activeMountId = 'repo-b'

    vi.spyOn(store, 'restoreMounts').mockResolvedValue(undefined)
    vi.spyOn(store, 'listDirectory').mockResolvedValue([])

    const headDeferred = createDeferred<string>()
    vi.spyOn(store, 'exists').mockImplementation(async (path, mountId) => {
      return mountId === 'repo-b' && (path === '/.git' || path === '/.git/HEAD' || path === '/.git/config')
    })

    const readTextSpy = vi.spyOn(store, 'readTextFile').mockImplementation(async (path, mountId) => {
      if (mountId === 'repo-b' && path === '/.git/HEAD') {
        return await headDeferred.promise
      }
      return '[remote "origin"]\n\turl = https://example.com/should-not-load.git\n'
    })

    const loadWrapper = await mountGitViewer()
    await flushPromises()

    const loadVm = loadWrapper.vm as unknown as GitViewerExposedVm
    expect(loadVm.isLoading).toBe(true)

    loadWrapper.unmount()
    mountedWrappers.pop()

    headDeferred.resolve('ref: refs/heads/should-not-apply\n')
    await flushPromises()

    expect(loadVm.isRepoValid).toBe(false)
    expect(loadVm.currentMountId).toBe('')
    expect(loadVm.branch).toBe('main')
    expect(loadVm.remoteUrl).toBeNull()
    expect(readTextSpy).toHaveBeenCalledTimes(1)
  })
})
