import { describe, expect, it } from 'vitest'
import { useDesktopStore, useNuxtApp } from '#imports'

describe('Nuxt integration smoke', () => {
  it('registers built-in apps from all app layers', async () => {
    const appIds = await useNuxtApp().runWithContext(() => {
      const store = useDesktopStore()
      return store.apps.map(app => app.id)
    })

    expect(appIds.sort()).toEqual([
      'browser',
      'calculator',
      'calendar',
      'camera',
      'clipboard',
      'clock',
      'dev-tools',
      'developer-docs',
      'file-manager',
      'git-viewer',
      'image-viewer',
      'minesweeper',
      'music-player',
      'screen-time',
      'settings',
      'sticky-notes',
      'task-manager',
      'terminal',
      'text-editor',
      'video-player',
      'whiteboard'
    ])
  })
})
