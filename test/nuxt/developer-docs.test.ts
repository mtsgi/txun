import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DeveloperDocsApp from '../../layers/developer-docs/app/components/apps/DeveloperDocsApp.vue'
import type { DocsBundle, DocsPage } from '../../packages/docs-engine/viewer/types'
import MarkdownPreview from '../../layers/text-editor/app/components/editor/MarkdownPreview.vue'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import { useDesktopStore, useFileSystemStore, useIntent, useState } from '#imports'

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

it('dispatches Markdown links through registered Intents and reports missing URL handlers', async () => {
  const { wrapper, windowId, desktop, app } = await mountApp()
  const markdown = desktop.apps.find(item => item.id === 'text-editor')!
  const editorId = desktop.openWindow(markdown)
  const routed: Record<string, unknown>[] = []
  const urlReceiver = { ...app, id: 'test-url-receiver', intents: [
    { actions: ['open'], kind: 'url' as const, urls: [{ scheme: 'https' }], window: 'reuse' as const },
    { actions: ['open'], kind: 'file' as const, extensions: ['txt'], priority: 100, window: 'reuse' as const },
    { actions: ['open'], kind: 'url' as const, urls: [{ scheme: 'journal' }, { scheme: 'javascript' }], window: 'reuse' as const }
  ] }
  desktop.registerApp(urlReceiver)
  const receiverId = desktop.openWindow(urlReceiver)
  const detach = useIntentStore().attach(receiverId, ({ items }) => {
    routed.push(...items)
  })
  const filesystem = useFileSystemStore()
  const restore = vi.spyOn(filesystem, 'restoreMounts').mockResolvedValue()
  const stat = vi.spyOn(filesystem, 'stat').mockImplementation(async ref => ({ ...ref, kind: 'file', name: 'notes.txt' }))
  const messages = useState<{ title?: string, color?: string }[]>('toasts', () => [])
  const noCandidate = () => expect(messages.value).toContainEqual(expect.objectContaining({
    title: expect.stringMatching(/No app|アプリがありません/), color: 'warning'
  }))
  const preview = await mountSuspended(MarkdownPreview, { props: {
    windowId: editorId,
    file: { mountId: 'external', path: '/documents/draft.md' },
    source: [
      '<a id="local"></a>', '', '[Local](#local)', '',
      '[Docs](txun://docs/api/filesystem#fileref-model)',
      '[Other](journal://app/today)',
      '[Unknown](no-app://sample/page)',
      '[Blocked](javascript:alert%280%29)',
      '[HTTPS](https://example.com/a#b)',
      '[File](./notes.txt)'
    ].join('\n')
  } })
  try {
    await vi.waitFor(() => expect(wrapper.text()).toMatch(/Online mode|オンライン閲覧/))
    const click = (label: string) => preview.findAll('button').find(button => button.text() === label)!.trigger('click')
    const local = vi.spyOn(preview.get('#md-local').element, 'scrollIntoView')
    await click('Local')
    expect(local).toHaveBeenCalledOnce()
    await click('Docs')
    await vi.waitFor(() => expect(wrapper.get('a[aria-current="location"]').text()).toBe('FileRef'))
    expect(desktop.topWindow?.id).toBe(windowId)

    await click('Other')
    await vi.waitFor(() => expect(routed).toContainEqual({ kind: 'url', url: 'journal://app/today' }))
    await click('HTTPS')
    await vi.waitFor(() => expect(routed).toContainEqual({ kind: 'url', url: 'https://example.com/a#b' }))
    await click('File')
    await vi.waitFor(() => expect(routed).toContainEqual({ kind: 'file', ref: { mountId: 'external', path: '/documents/notes.txt' } }))
    const count = routed.length
    await click('Blocked')
    await flushPromises()
    expect(routed).toHaveLength(count)

    await click('Unknown')
    await vi.waitFor(noCandidate)
    messages.value = []
    desktop.apps = desktop.apps.filter(item => item.id !== app.id)
    await click('Docs')
    await vi.waitFor(noCandidate)
  } finally {
    preview.unmount()
    wrapper.unmount()
    detach()
    messages.value = []
    stat.mockRestore()
    restore.mockRestore()
    desktop.apps = desktop.apps.filter(item => item.id !== urlReceiver.id)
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
