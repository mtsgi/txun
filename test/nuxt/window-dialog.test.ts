import { mountSuspended } from '@nuxt/test-utils/runtime'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { useWindowDialog } from '#imports'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useWindowDialogStore } from '#layers/txunos-core/app/stores/window-dialog'
import DesktopWindowDialog from '#layers/txunos-core/app/components/desktop/DesktopWindowDialog.vue'

describe('TxunOS window dialog UI', () => {
  it('shows prompt options, focuses the input and renders validation before resolving', async () => {
    const host = await mountSuspended(DesktopWindowDialog)
    try {
      const dialogs = useWindowDialog()
      const result = dialogs.prompt({
        title: 'Rename item',
        description: 'Choose a new name.',
        inputLabel: 'Name',
        initialValue: 'Current',
        placeholder: 'New name',
        confirmLabel: 'Apply',
        cancelLabel: 'Keep current',
        validate: value => value.includes('/') ? 'No slash allowed' : undefined
      })
      await flushPromises()
      const modal = new DOMWrapper(document.body).get('[role="dialog"]')
      const input = modal.get('input')
      expect(modal.text()).toContain('Rename item')
      expect(modal.text()).toContain('Choose a new name.')
      expect(modal.text()).toContain('Keep current')
      expect(modal.get('label').text()).toBe('Name')
      expect(input.attributes('placeholder')).toBe('New name')
      expect((input.element as HTMLInputElement).value).toBe('Current')
      await vi.waitFor(() => expect(document.activeElement).toBe(input.element))

      await input.setValue('invalid/name')
      await modal.get('form').trigger('submit')
      expect(modal.text()).toContain('No slash allowed')
      await input.setValue('Updated')
      expect(modal.text()).not.toContain('No slash allowed')
      await modal.get('form').trigger('submit')
      await expect(result).resolves.toBe('Updated')
    } finally {
      const store = useWindowDialogStore()
      if (store.active) store.cancel(store.active.id)
      host.unmount()
    }
  })

  it('shows the next owner after closing a window and cancels it on Escape', async () => {
    const host = await mountSuspended(DesktopWindowDialog)
    const desktop = useDesktopStore()
    const app = desktop.apps.find(item => item.id === 'file-manager')!
    const first = desktop.openWindow(app)
    const second = desktop.openWindow(app)
    try {
      const one = useWindowDialog(first).confirm({
        title: 'Remove first item', confirmLabel: 'Delete', destructive: true
      })
      const two = useWindowDialog(first).prompt({ windowId: second, title: 'Second item', initialValue: 'Second name' })
      await flushPromises()
      const body = new DOMWrapper(document.body)
      expect(body.get('[role="dialog"]').get('button[type="submit"]').classes()).toContain('bg-error')
      desktop.closeWindow(first)
      await expect(one).resolves.toBe(false)
      await flushPromises()

      expect(body.get('[role="dialog"]').text()).toContain('Second item')
      expect((body.get('[role="dialog"] input').element as HTMLInputElement).value).toBe('Second name')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await expect(two).resolves.toBeNull()
      await flushPromises()
      expect(body.find('[role="dialog"]').exists()).toBe(false)
    } finally {
      desktop.closeWindow(first)
      desktop.closeWindow(second)
      host.unmount()
    }
  })
})
