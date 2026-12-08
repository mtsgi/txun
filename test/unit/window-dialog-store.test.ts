import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import type { AppMeta } from '../../layers/core/app/stores/desktop'
import { useWindowDialogStore } from '../../layers/core/app/stores/window-dialog'

const app: AppMeta = {
  id: 'dialogs', name: 'Dialogs', nameKey: 'app.dialogs', icon: 'i-lucide-message-square',
  component: 'AppsDialogs', defaultWidth: 640, defaultHeight: 480
}

describe('window dialog queue', () => {
  let pinia: ReturnType<typeof createPinia>
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
  })
  afterEach(() => disposePinia(pinia))

  it('keeps invalid prompts pending and resolves the submitted string after validation', async () => {
    const dialogs = useWindowDialogStore()
    const result = dialogs.prompt({
      initialValue: 'original',
      validate: value => value.includes('/') ? 'Invalid name' : undefined
    })
    const id = dialogs.active!.id
    expect(dialogs.submit(id, '')).toBe('required')
    expect(dialogs.submit(id, '  ')).toBe('required')
    expect(dialogs.submit(id, 'a/b')).toEqual({ message: 'Invalid name' })
    expect(dialogs.active?.id).toBe(id)
    expect(dialogs.submit(id, ' Renamed ')).toBeUndefined()
    await expect(result).resolves.toBe(' Renamed ')
    expect(dialogs.active).toBeUndefined()
  })

  it('allows an empty result only when requested', async () => {
    const dialogs = useWindowDialogStore()
    const result = dialogs.prompt({ allowEmpty: true })
    dialogs.submit(dialogs.active!.id)
    await expect(result).resolves.toBe('')
  })

  it('keeps results and initial values separate across owner windows in arrival order', async () => {
    const desktop = useDesktopStore()
    const first = desktop.openWindow(app)
    const second = desktop.openWindow(app)
    const dialogs = useWindowDialogStore()
    const one = dialogs.prompt({ windowId: first, initialValue: 'one' })
    const two = dialogs.prompt({ windowId: second, initialValue: 'two' })
    const confirmation = dialogs.confirm({ windowId: first })
    const firstId = dialogs.active!.id

    expect(dialogs.active).toMatchObject({ options: { windowId: first, initialValue: 'one' } })
    dialogs.submit(firstId, 'first result')
    await expect(one).resolves.toBe('first result')
    expect(dialogs.active).toMatchObject({ options: { windowId: second, initialValue: 'two' } })
    dialogs.cancel(firstId)
    expect(dialogs.active?.options.windowId).toBe(second)
    dialogs.submit(dialogs.active!.id, 'second result')
    await expect(two).resolves.toBe('second result')
    dialogs.submit(dialogs.active!.id)
    await expect(confirmation).resolves.toBe(true)
    expect(dialogs.active).toBeUndefined()
  })

  it('cancels all requests of a closed window and preserves requests from other windows', async () => {
    const desktop = useDesktopStore()
    const owner = desktop.openWindow(app)
    const other = desktop.openWindow(app)
    const dialogs = useWindowDialogStore()
    const prompt = dialogs.prompt({ windowId: owner })
    const otherPrompt = dialogs.prompt({ windowId: other, initialValue: 'other' })
    const confirm = dialogs.confirm({ windowId: owner })
    const alert = dialogs.alert({ windowId: owner })

    desktop.closeWindow(owner)
    await expect(prompt).resolves.toBeNull()
    await expect(confirm).resolves.toBe(false)
    await expect(alert).resolves.toBeUndefined()
    expect(dialogs.active).toMatchObject({ options: { windowId: other, initialValue: 'other' } })
    dialogs.cancel(dialogs.active!.id)
    await expect(otherPrompt).resolves.toBeNull()
    expect(dialogs.active).toBeUndefined()
    await expect(dialogs.confirm({ windowId: owner })).resolves.toBe(false)
  })

  it('resolves a message on acknowledgment and a confirmation on explicit cancel', async () => {
    const dialogs = useWindowDialogStore()
    const alert = dialogs.alert({ description: 'Message' })
    const confirm = dialogs.confirm({ destructive: true })
    dialogs.submit(dialogs.active!.id)
    await expect(alert).resolves.toBeUndefined()
    dialogs.cancel(dialogs.active!.id)
    await expect(confirm).resolves.toBe(false)
  })
})
