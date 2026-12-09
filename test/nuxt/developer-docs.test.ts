import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DeveloperDocsApp from '../../layers/developer-docs/app/components/apps/DeveloperDocsApp.vue'
import type { DocsBundle, DocsPage } from '../../packages/docs-engine/viewer/types'
import { useDesktopStore, useIntent, useState } from '#imports'

const services = vi.hoisted(() => ({
  readSavedDocs: vi.fn(),
  readDocsManifest: vi.fn(),
  downloadDocs: vi.fn(),
  saveDocs: vi.fn(),
  prepareDocsShell: vi.fn()
}))
vi.mock('../../layers/developer-docs/app/offline', () => ({
  readSavedDocs: services.readSavedDocs,
  readDocsManifest: services.readDocsManifest,
  downloadDocs: services.downloadDocs,
  saveDocs: services.saveDocs
}))
vi.mock('../../layers/developer-docs/app/shell-cache', () => ({ prepareDocsShell: services.prepareDocsShell }))

const home: DocsPage = {
  id: 'guide/getting-started', title: 'Getting Started', description: 'Start here',
  category: 'guide', order: 1, headings: [], html: '<p>Getting Started</p>', code: []
}
const filesystem: DocsPage = {
  id: 'api/filesystem', title: 'Filesystem', description: 'FileRef', apiGroup: 'filesystem',
  category: 'api', order: 1, headings: [{ id: 'fileref-model', title: 'FileRef', depth: 2 }],
  html: '<h2 id="fileref-model">FileRef</h2>', code: []
}
const description = { ja: 'ファイル操作', en: 'File operations' }
const bundle: DocsBundle = {
  schema: 2, version: '2', commit: 'abc',
  api: { filesystem: { id: 'filesystem', title: description, description, symbols: [{
    anchor: 'usefilesystem', name: 'useFileSystem', kind: 'composable',
    signature: 'function useFileSystem(): FileSystemApi', signatureHtml: '<pre>function useFileSystem(): FileSystemApi</pre>',
    source: { file: 'layers/core/app/composables/useFileSystem.ts', line: 7 },
    params: [], members: [], summary: description, returns: description
  }] } },
  editions: { ja: { pages: [home, filesystem], search: '' }, en: { pages: [home, filesystem], search: '' } }
}
const record = { digest: 'new', data: bundle }

beforeEach(() => {
  vi.resetAllMocks()
  services.readSavedDocs.mockResolvedValue(undefined)
  services.prepareDocsShell.mockResolvedValue('unavailable')
  services.saveDocs.mockResolvedValue(undefined)
  services.readDocsManifest.mockResolvedValue({ digest: 'new' })
  services.downloadDocs.mockResolvedValue(record)
  useState<DocsBundle | undefined>('developer-docs:bundle').value = undefined
  useState('developer-docs:phase').value = 'idle'
})

afterEach(() => {
  const desktop = useDesktopStore()
  for (const window of desktop.windows.slice()) desktop.closeWindow(window.id)
})

async function mountApp() {
  const desktop = useDesktopStore()
  const app = desktop.apps.find(item => item.id === 'developer-docs')!
  const windowId = desktop.openWindow(app)
  const wrapper = await mountSuspended(DeveloperDocsApp, { props: { windowId } })
  return { wrapper, windowId, desktop, app }
}

it('shows online mode in a standalone host and opens an API symbol through the retained Intent window', async () => {
  const { wrapper, windowId, desktop, app } = await mountApp()
  try {
    await vi.waitFor(() => expect(wrapper.text()).toMatch(/Online mode|オンライン閲覧/))
    expect(wrapper.text()).not.toMatch(/Sync failed|同期に失敗/)
    const request = (url: string) => useIntent().dispatchIntent({ action: 'open', items: [{ kind: 'url', url }] })
    expect((await request('txun://docs/api/filesystem#usefilesystem')).items[0]).toMatchObject({ status: 'delivered', windowId })
    await flushPromises()
    expect(wrapper.get('#usefilesystem').text()).toBe('useFileSystem')
    expect(wrapper.get('a[aria-current="location"]').text()).toBe('useFileSystem')
    await request('txun://docs/api/filesystem#operations')
    await flushPromises()
    expect(wrapper.get('a[aria-current="location"]').text()).toBe('useFileSystem')
    await request('txun://docs/api/filesystem#missing')
    await flushPromises()
    expect(wrapper.text()).toMatch(/Requested section was not found|指定された見出しが見つかりませんでした/)
    desktop.apps = desktop.apps.filter(item => item.id !== app.id)
    expect((await request('txun://docs/api/filesystem')).status).toBe('no-candidate')
  } finally {
    wrapper.unmount()
    if (!desktop.apps.some(item => item.id === app.id)) desktop.registerApp(app)
  }
})

it('retains the previously committed version on update failure and replaces it on retry', async () => {
  services.prepareDocsShell.mockResolvedValue('ready')
  services.readSavedDocs.mockResolvedValue({ digest: 'old', data: { ...bundle, version: '1', commit: 'old' } })
  services.downloadDocs.mockRejectedValueOnce(new Error('Incomplete documentation'))
  const { wrapper } = await mountApp()
  try {
    await vi.waitFor(() => expect(wrapper.text()).toMatch(/Continuing with|保存済み/))
    expect(useState<DocsBundle>('developer-docs:bundle').value.commit).toBe('old')
    expect(services.saveDocs).not.toHaveBeenCalled()
    const retry = wrapper.findAll('button').find(button => /Retry|再試行/.test(button.text()))
    expect(retry).toBeDefined()
    await retry?.trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toMatch(/Offline ready|オフライン対応/))
    expect(useState<DocsBundle>('developer-docs:bundle').value.commit).toBe('abc')
    expect(services.saveDocs).toHaveBeenCalledExactlyOnceWith(expect.any(URL), record)
  } finally {
    wrapper.unmount()
  }
})
