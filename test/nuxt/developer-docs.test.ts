import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import DeveloperDocsApp from '../../layers/developer-docs/app/components/apps/DeveloperDocsApp.vue'
import type { DocsBundle } from '../../packages/docs-engine/viewer/types'
import { useDesktopStore, useIntent, useState } from '#imports'

vi.mock('../../layers/developer-docs/app/offline', () => ({
  readSavedDocs: async () => undefined,
  readDocsManifest: async () => {
    throw new Error('Offline')
  }
}))
vi.mock('../../layers/developer-docs/app/shell-cache', () => ({ prepareDocsShell: async () => false }))

it('delivers an internal URL to the existing docs window and retains its content on update failure', async () => {
  const desktop = useDesktopStore()
  const app = desktop.apps.find(item => item.id === 'developer-docs')!
  const windowId = desktop.openWindow(app)
  const state = useState<DocsBundle | undefined>('developer-docs:bundle')
  const pages = [{
    id: 'api/filesystem',
    title: 'Filesystem',
    description: 'FileRef',
    category: 'api' as const,
    order: 1,
    headings: [{ id: 'operations', title: 'Operations', depth: 2 }],
    html: '<h2 id="operations">Operations</h2>',
    code: []
  }]
  state.value = { schema: 1, commit: 'abc', version: '1', editions: { ja: { pages, search: '' }, en: { pages, search: '' } } }
  const wrapper = await mountSuspended(DeveloperDocsApp, { props: { windowId } })
  try {
    const request = (url: string) => useIntent().dispatchIntent({ action: 'open', items: [{ kind: 'url', url }] })
    expect((await request('txun://docs/api/filesystem#operations')).items[0]).toMatchObject({ status: 'delivered', windowId })
    await flushPromises()
    expect(wrapper.get('#operations').text()).toBe('Operations')
    expect(wrapper.get('a[aria-current="location"]').text()).toBe('Operations')
    await request('txun://docs/api/filesystem#missing')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(wrapper.get('#operations').text()).toBe('Operations')
    desktop.apps = desktop.apps.filter(item => item.id !== app.id)
    expect((await request('txun://docs/api/filesystem')).status).toBe('no-candidate')
  } finally {
    state.value = undefined
    wrapper.unmount()
    desktop.closeWindow(windowId)
    if (!desktop.apps.some(item => item.id === app.id)) desktop.registerApp(app)
  }
})
