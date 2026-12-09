import { mountSuspended } from '@nuxt/test-utils/runtime'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useWindowDialog } from '#imports'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useWindowDialogStore } from '#layers/txunos-core/app/stores/window-dialog'
import WindowDialogHost from '#layers/txunos-core/app/components/desktop/WindowDialogHost.vue'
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

  it('renders independent window hosts and cancels only the focused owner on Escape', async () => {
    const desktop = useDesktopStore()
    const app = desktop.apps.find(item => item.id === 'file-manager')!
    const first = desktop.openWindow(app)
    const second = desktop.openWindow(app)
    const host = await mountSuspended(defineComponent({
      setup: () => () => h('div', [
        h(WindowDialogHost, { 'windowId': first, 'data-owner': 'first' }),
        h(WindowDialogHost, { 'windowId': second, 'data-owner': 'second' })
      ])
    }))
    try {
      const one = useWindowDialog(first).confirm({
        title: 'Remove first item', confirmLabel: 'Delete', destructive: true
      })
      const two = useWindowDialog(first).prompt({ windowId: second, title: 'Second item', initialValue: 'Second name' })
      await flushPromises()
      const firstModal = host.get('[data-owner="first"] [role="dialog"]')
      const secondModal = host.get('[data-owner="second"] [role="dialog"]')
      expect(firstModal.get('button[type="submit"]').classes()).toContain('bg-error')
      expect(secondModal.text()).toContain('Second item')
      expect((secondModal.get('input').element as HTMLInputElement).value).toBe('Second name')
      await firstModal.trigger('keydown', { key: 'Escape' })
      expect(host.find('[data-owner="first"] [role="dialog"]').exists()).toBe(true)
      await secondModal.get('input').trigger('keydown', { key: 'Escape' })
      await expect(two).resolves.toBeNull()
      desktop.closeWindow(first)
      await expect(one).resolves.toBe(false)
      expect(host.find('[role="dialog"]').exists()).toBe(false)
    } finally {
      desktop.closeWindow(first)
      desktop.closeWindow(second)
      host.unmount()
    }
  })
})
