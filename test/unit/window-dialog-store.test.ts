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

  it('runs each owner independently and uses a FIFO across ordinary request types', async () => {
    const desktop = useDesktopStore()
    const first = desktop.openWindow(app)
    const second = desktop.openWindow(app)
    const dialogs = useWindowDialogStore()
    const one = dialogs.prompt({ windowId: first, initialValue: 'one' })
    const two = dialogs.prompt({ windowId: second, initialValue: 'two' })
    const file = dialogs.requestFile(first, { kind: 'open-directory', options: {} })
    const confirm = dialogs.confirm({ windowId: first })
    const global = dialogs.alert({})
    const firstId = dialogs.activeFor(first)!.id
    const secondId = dialogs.activeFor(second)!.id

    expect(dialogs.activeFor(first)).toMatchObject({ options: { initialValue: 'one' } })
    expect(dialogs.activeFor(second)).toMatchObject({ options: { initialValue: 'two' } })
    dialogs.submit(secondId, 'second result')
    await expect(two).resolves.toBe('second result')
    expect(dialogs.active).toMatchObject({ kind: 'alert' })
    dialogs.cancel(dialogs.active!.id)
    await global

    dialogs.submit(firstId, 'first result')
    await expect(one).resolves.toBe('first result')
    expect(dialogs.activeFor(first)).toMatchObject({ kind: 'file' })
    dialogs.cancel(firstId)
    const ref = { mountId: 'drive', path: '/' }
    dialogs.finishFile(dialogs.activeFor(first)!.id, ref)
    await expect(file).resolves.toEqual(ref)
    dialogs.submit(dialogs.activeFor(first)!.id)
    await expect(confirm).resolves.toBe(true)
  })

  it('only settles the top child and cancels the whole stack and queue on window close', async () => {
    const desktop = useDesktopStore()
    const owner = desktop.openWindow(app)
    const other = desktop.openWindow(app)
    const dialogs = useWindowDialogStore()
    const file = dialogs.requestFile(owner, { kind: 'save-file', options: {} })
    const fileId = dialogs.activeFor(owner)!.id
    const queued = dialogs.confirm({ windowId: owner })
    const otherPrompt = dialogs.prompt({ windowId: other, initialValue: 'other' })
    const child = dialogs.prompt({ windowId: owner }, fileId)
    const childId = dialogs.activeFor(owner)!.id
    dialogs.cancel(fileId)
    expect(dialogs.activeFor(owner)?.id).toBe(childId)
    dialogs.submit(childId, 'Folder')
    await expect(child).resolves.toBe('Folder')
    expect(dialogs.activeFor(owner)?.id).toBe(fileId)
    await expect(dialogs.confirm({ windowId: other }, fileId)).resolves.toBe(false)
    const overwrite = dialogs.confirm({ windowId: owner }, fileId)

    desktop.closeWindow(owner)
    await expect(file).resolves.toBeNull()
    await expect(overwrite).resolves.toBe(false)
    await expect(queued).resolves.toBe(false)
    expect(dialogs.activeFor(other)).toMatchObject({ options: { initialValue: 'other' } })
    dialogs.cancel(dialogs.activeFor(other)!.id)
    await expect(otherPrompt).resolves.toBeNull()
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
