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
      'gallery',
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

it('provides manifest metadata and keeps existing automatic media handlers', async () => {
  const { intentKeys, resolveIntentCandidates, preferredIntentCandidate } = await import('#layers/txunos-core/app/utils/intent')
  const apps = useDesktopStore().apps
  for (const app of apps) {
    expect(app.package?.name).toBe('@txun/' + app.id)
    expect(app.package?.version).toBeTruthy()
    expect(app.description?.ja).toBeTruthy()
    expect(app.description?.en).toBeTruthy()
  }
  for (const [filename, expected] of [['a.jpg', 'image-viewer'], ['b.mp4', 'video-player']] as const) {
    const keys = intentKeys('open', { kind: 'file', ref: { mountId: 'a', path: '/' + filename } })
    const candidates = resolveIntentCandidates(apps, keys)
    expect(candidates.some(c => c.app.id === 'gallery')).toBe(true)
    expect(preferredIntentCandidate(candidates, keys, [])?.app.id).toBe(expected)
  }
})
