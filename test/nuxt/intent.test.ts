import { EditorView } from '@codemirror/view'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, disposePinia, getActivePinia, setActivePinia } from 'pinia'
import { useIntent } from '#imports'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import type { AppMeta } from '#layers/txunos-core/app/stores/desktop'
import { useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import type { IntentPreferences } from '#layers/txunos-core/app/stores/intent'
import type { Intent, IntentData, IntentRule } from '#layers/txunos-core/app/utils/intent'
import DesktopIntentChooser from '#layers/txunos-core/app/components/desktop/DesktopIntentChooser.vue'
import TextEditor from '#layers/txunos-text-editor/app/components/apps/TextEditor.vue'
import SettingsDefaultApps from '#layers/txunos-settings/app/components/settings/SettingsDefaultApps.vue'
import BrowserApp from '#layers/txunos-browser/app/components/apps/BrowserApp.vue'

const storage = vi.hoisted(() => ({ preferences: undefined as IntentPreferences | undefined }))
vi.mock('#layers/txunos-core/app/utils/filesystem-storage', async importOriginal => ({
  ...await importOriginal<typeof import('#layers/txunos-core/app/utils/filesystem-storage')>(),
  loadFilesystemState: async () => structuredClone(storage.preferences),
  updateFilesystemState: async (_: string, update: (previous: IntentPreferences | undefined) => IntentPreferences) => {
    storage.preferences = structuredClone(update(structuredClone(storage.preferences)))
    return structuredClone(storage.preferences)
  }
}))

const app = (id: string, ...intents: IntentRule[]): AppMeta => ({
  id, name: id, nameKey: id, icon: 'i-lucide-file', component: '', defaultWidth: 500, defaultHeight: 400, intents
})
const file = (mountId: string, path: string): IntentData => ({
  kind: 'file', ref: { mountId, path }
})
const openFile = (...items: IntentData[]): Intent => ({ action: 'open', items })
const text = (content: string): IntentData => ({ kind: 'text', text: content })

describe('Intent app integration', () => {
  let desktop: ReturnType<typeof useDesktopStore>
  let broker: ReturnType<typeof useIntentStore>
  let registered: AppMeta[]
  let filesystem: ReturnType<typeof useFileSystemStore>

  beforeEach(async () => {
    desktop = useDesktopStore()
    broker = useIntentStore()
    filesystem = useFileSystemStore()
    registered = desktop.apps.slice()
    vi.spyOn(filesystem, 'restoreMounts').mockResolvedValue()
    vi.spyOn(filesystem, 'stat').mockImplementation(async ref => ({ ...ref, name: ref.path.slice(1), kind: 'file' }))
    vi.spyOn(filesystem, 'readFileBlob').mockImplementation(async ref => new File([ref.mountId + ':' + ref.path], 'test.txt'))
    vi.spyOn(filesystem, 'readTextFile').mockImplementation(async ref => `${ref.mountId}:${ref.path}`)
    await broker.resetDefaults()
    await broker.setScope('current')
  })

  afterEach(() => {
    for (const window of desktop.windows.slice()) desktop.closeWindow(window.id)
    for (const desk of desktop.virtualDesktops.slice(1)) desktop.removeVirtualDesktop(desk.id)
    desktop.apps = registered
    vi.restoreAllMocks()
  })

  it('delivers mixed formats by app in input order and preserves separate mounts', async () => {
    const writer = app('writer', { actions: ['open'], kind: 'file', extensions: ['txt'], window: 'reuse', batch: true })
    const viewer = app('viewer', { actions: ['open'], kind: 'file', extensions: ['png'], window: 'new' })
    desktop.apps = [writer, viewer]
    const intent = openFile(file('first', '/same.txt'), file('first', '/one.png'), file('second', '/same.txt'), file('first', '/two.png'))
    const dispatch = useIntent().dispatchIntent(intent)
    await vi.waitFor(() => expect(desktop.windows).toHaveLength(3))
    const seen = new Map<string, Intent>()
    for (const window of desktop.windows) {
      broker.attach(window.id, (received) => {
        seen.set(window.id, received)
      })
    }
    const result = await dispatch
    expect(result.status).toBe('delivered')
    expect(result.items.map(item => item.status === 'delivered' && item.appId)).toEqual(['writer', 'viewer', 'writer', 'viewer'])
    const writerId = desktop.windows.find(window => window.appId === 'writer')!.id
    expect(seen.get(writerId)?.items).toEqual([intent.items[0], intent.items[2]])
  })

  it('keeps the entire batch pending while choosing and aborts on source close', async () => {
    const editor = app('editor', { actions: ['open'], kind: 'file', extensions: ['txt'], window: 'new' })
    const other = app('other', { actions: ['open'], kind: 'file', extensions: ['png'], window: 'new' })
    desktop.apps = [editor, other]
    const source = desktop.openWindow(app('source'))
    const dispatch = useIntent(source).dispatchIntent(openFile(file('a', '/known.txt'), file('b', '/unknown.foo'), file('c', '/unknown.other')))
    await vi.waitFor(() => expect(broker.activeChoice?.label).toContain('unknown.foo'))
    broker.finishChoice(broker.activeChoice!.id, { appId: 'editor', always: true })
    await vi.waitFor(() => expect(broker.activeChoice?.label).toContain('unknown.other'))
    expect(desktop.windows).toHaveLength(1)
    desktop.closeWindow(source)
    expect((await dispatch).status).toBe('cancelled')
    expect(desktop.windows).toHaveLength(0)
    expect(broker.preferences.defaults).toEqual([])
  })

  it('renders the unknown-format warning and persists an explicit default through store restoration', async () => {
    desktop.apps = [
      app('editor', { actions: ['open'], kind: 'file', extensions: ['txt'], window: 'new' }),
      app('calculator')
    ]
    const host = await mountSuspended(DesktopIntentChooser)
    try {
      const request = useIntent().dispatchIntent(openFile(file('disk', '/sample.ZZZ')))
      await vi.waitFor(() => expect(broker.activeChoice?.label).toContain('sample.ZZZ'))
      await flushPromises()
      const dialog = new DOMWrapper(document.body).get('[role="dialog"]')
      expect(dialog.text()).toContain('editor')
      expect(dialog.text()).not.toContain('calculator')
      await dialog.get('[role="radio"]').trigger('click')
      expect(dialog.text()).toContain('may not support this format')
      await dialog.findAll('button').at(-1)!.trigger('click')
      await vi.waitFor(() => expect(desktop.windows).toHaveLength(1))
      broker.attach(desktop.windows[0]!.id, () => {})
      expect((await request).status).toBe('delivered')
      const previousPinia = getActivePinia()
      const pinia = createPinia()
      try {
        const restored = useIntentStore(pinia)
        await restored.initialize()
        expect(restored.preferences.defaults).toEqual(broker.preferences.defaults)
        const [entry] = restored.preferences.defaults
        expect(entry?.key.value).toBe('zzz')
        if (entry) {
          await restored.setDefaults([{ ...entry, appId: 'another' }])
          expect(storage.preferences?.defaults.at(0)?.appId).toBe('another')
          await restored.resetDefaults(JSON.stringify(['open', 'file', 'extension', 'zzz']))
          expect(storage.preferences?.defaults).toEqual([])
        }
      } finally {
        disposePinia(pinia)
        setActivePinia(previousPinia)
      }
    } finally {
      host.unmount()
    }
  })

  it('creates an action-specific MIME category default from Settings, restores it and resets it', async () => {
    desktop.apps = [
      app('image-fixture', { actions: ['open', 'view', 'export'], kind: 'file', extensions: ['png'], mimeTypes: ['image/png'], window: 'new' })
    ]
    const windowId = desktop.openWindow(app('settings'))
    const settings = await mountSuspended(SettingsDefaultApps, { props: { windowId } })
    try {
      await flushPromises()
      expect(settings.get('[role="tab"][aria-selected="true"]').text()).toBe('Open')
      const view = settings.findAll('[role="tab"]').find(tab => tab.text() === 'View')
      expect(view).toBeDefined()
      await view?.trigger('mousedown', { button: 0 })
      await flushPromises()
      expect(settings.get('[role="tab"][aria-selected="true"]').text()).toBe('View')
      expect(settings.findAll('[role="tab"]').map(tab => tab.text())).toContain('export')
      const category = settings.findAll('li').find(row => row.text().includes('image/*'))!
      expect(category.text()).toContain('Automatic')
      expect(settings.text()).toContain('image/png')
      await category.get('button').trigger('click')
      expect(broker.activeChoice?.label).toBe('View · image/*')
      expect(broker.activeChoice?.candidates[0]?.specificity).toBe(0)
      broker.finishChoice(broker.activeChoice!.id, { appId: 'image-fixture', always: true })
      await flushPromises()
      expect(storage.preferences?.defaults).toEqual([
        { key: { action: 'view', kind: 'file', format: 'mime', value: 'image/*' }, appId: 'image-fixture' }
      ])
      const previousPinia = getActivePinia()
      const pinia = createPinia()
      try {
        const restored = useIntentStore(pinia)
        await restored.initialize()
        expect(restored.preferences.defaults).toEqual(broker.preferences.defaults)
      } finally {
        disposePinia(pinia)
        setActivePinia(previousPinia)
      }
      await category.get('button[aria-label="Reset"]').trigger('click')
      await flushPromises()
      expect(storage.preferences?.defaults).toEqual([])
      expect(category.text()).toContain('Automatic')
    } finally {
      settings.unmount()
    }
  })

  it('routes shared media formats by play MIME while retaining open and user defaults', async () => {
    const openWindow = desktop.openWindow.bind(desktop)
    vi.spyOn(desktop, 'openWindow').mockImplementation((meta, options, forceNew) => {
      const id = openWindow(meta, options, forceNew)
      broker.attach(id, () => {})
      return id
    })
    for (const [ext, audio, video, ambiguous] of [
      ['ogg', 'audio/ogg', 'video/ogg', 'application/ogg'],
      ['webm', 'audio/webm', 'video/webm', 'application/octet-stream']
    ] as const) {
      const item = file('drive', `/sample.${ext}`)
      for (const [action, mime, expected] of [
        ['play', audio, 'music-player'], ['play', video, 'video-player'],
        ['play', ambiguous, 'video-player'], ['play', undefined, 'video-player'],
        ['open', audio, 'video-player']
      ] as const) {
        vi.mocked(filesystem.stat).mockImplementation(async ref => ({ ...ref, name: ref.path.slice(1), kind: 'file', mime }))
        const result = await useIntent().dispatchIntent({ action, items: [item] })
        expect(result.items[0]).toMatchObject({ status: 'delivered', appId: expected })
      }
      await broker.setDefaults([{ key: { action: 'play', kind: 'file', format: 'extension', value: ext }, appId: 'video-player' }])
      vi.mocked(filesystem.stat).mockImplementation(async ref => ({ ...ref, name: ref.path.slice(1), kind: 'file', mime: audio }))
      expect((await useIntent().dispatchIntent({ action: 'play', items: [item] })).items[0])
        .toMatchObject({ status: 'delivered', appId: 'video-player' })
    }
  })

  it('uses current-desktop scope then restores the most recently focused receiver across desktops', async () => {
    const writer = app('writer', { actions: ['open'], kind: 'text', window: 'reuse' })
    desktop.apps = [writer]
    const origin = desktop.activeVirtualDesktopId
    desktop.addVirtualDesktop()
    const other = desktop.virtualDesktops.find(item => item.id !== origin)!.id
    desktop.switchVirtualDesktop(other)
    const remote = desktop.openWindow(writer)
    broker.attach(remote, () => {})
    desktop.minimizeWindow(remote)
    desktop.switchVirtualDesktop(origin)
    const first = useIntent().dispatchIntent(openFile(text('first')))
    await vi.waitFor(() => expect(desktop.activeWindows).toHaveLength(1))
    const local = desktop.activeWindows[0]!.id
    broker.attach(local, () => {})
    expect((await first).items[0]).toMatchObject({ windowId: local })
    await broker.setScope('all')
    desktop.focusWindow(remote)
    expect((await useIntent().dispatchIntent(openFile(text('second')))).items[0]).toMatchObject({ windowId: remote })
    expect(desktop.activeVirtualDesktopId).toBe(other)
    expect(desktop.getWindowById(remote)?.isMinimized).toBe(false)
  })

  it('opens new Text Editor tabs without replacing a dirty tab or collapsing equal paths', async () => {
    const editor = desktop.apps.find(item => item.id === 'text-editor')!
    const id = desktop.openWindow(editor)
    const wrapper = await mountSuspended(TextEditor, { props: { windowId: id } })
    try {
      await flushPromises()
      await vi.waitFor(() => expect(wrapper.find('.cm-editor').exists()).toBe(true))
      EditorView.findFromDOM(wrapper.get('.cm-editor').element as HTMLElement)!.dispatch({ changes: { from: 0, insert: 'unsaved draft' } })
      const first = await useIntent().dispatchIntent(openFile(file('alpha', '/same.txt'), file('beta', '/same.txt')))
      expect(first.items.every(item => item.status === 'delivered' && item.windowId === id)).toBe(true)
      await flushPromises()
      await vi.waitFor(() => expect(wrapper.get('.cm-content').text(), wrapper.text()).toBe('beta:/same.txt'))
      const draft = wrapper.findAll('[role=tab]').find(button => button.text().includes('untitled.md'))
      expect(draft).toBeDefined()
      await draft?.trigger('click')
      expect(wrapper.get('.cm-content').text()).toBe('unsaved draft')
    } finally {
      wrapper.unmount()
    }
  })

  it('opens Browser HTML in a double-nested opaque sandbox and isolates external URL tabs without allow-same-origin', async () => {
    const browser = desktop.apps.find(item => item.id === 'browser')!
    const id = desktop.openWindow(browser)
    const wrapper = await mountSuspended(BrowserApp, {
      props: { windowId: id },
      global: { stubs: { UTooltip: { template: '<slot />' } } }
    })
    try {
      const htmlContent = '<!doctype html><html><head><title>Sample</title><style>p{color:red}</style></head><body><p>hi</p><script>document.title="ready"</script></body></html>'
      vi.mocked(filesystem.readFileBlob).mockResolvedValue(new File([htmlContent], 'sample.HTML', { type: 'text/html' }))
      vi.mocked(filesystem.readTextFile).mockResolvedValue(htmlContent)
      filesystem.mounts = [{
        id: 'disk',
        name: 'Disk',
        kind: 'internal',
        permission: 'granted',
        available: true,
        createdAt: 0,
        updatedAt: 0
      }]
      filesystem.isRestored = true

      const result = await useIntent().dispatchIntent({ action: 'view', items: [file('disk', '/sample.HTML')] })
      expect(result.items[0]).toMatchObject({ windowId: id })
      await flushPromises()
      await vi.waitFor(() => expect(wrapper.find('iframe[srcdoc]').exists()).toBe(true))

      const frame = wrapper.get('iframe[srcdoc]')
      expect(frame.attributes('sandbox')).toBe('allow-scripts')
      expect(frame.attributes('srcdoc')).toContain('frame-src')
      expect(frame.attributes('srcdoc')).toContain('sandbox="allow-scripts"')
      expect(frame.attributes('srcdoc')).not.toContain('allow-same-origin')
      expect(frame.attributes('srcdoc')).toContain('RTCPeerConnection')

      await useIntent().dispatchIntent({ action: 'open', items: [{ kind: 'url', url: 'https://example.org/' }] })
      await flushPromises()
      const extFrame = wrapper.get('iframe[src="https://example.org/"]')
      expect(extFrame.attributes('srcdoc')).toBeUndefined()
      expect(extFrame.attributes('sandbox')).toBe('allow-scripts allow-forms')
      expect(extFrame.attributes('sandbox')).not.toContain('allow-same-origin')
      expect(extFrame.attributes('sandbox')).not.toContain('allow-popups')
      // Local tab stays mounted (hidden via v-show) for normal tab-switch state retention
      expect(wrapper.find('iframe[srcdoc]').exists()).toBe(true)
    } finally {
      wrapper.unmount()
    }
  })
})
