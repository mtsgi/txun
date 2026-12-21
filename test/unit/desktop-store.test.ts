import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import type { AppMeta } from '../../layers/core/app/stores/desktop'

const mockApp: AppMeta = {
  id: 'test-app',
  name: 'Test App',
  nameKey: 'apps.test.name',
  icon: 'i-lucide-star',
  component: 'AppsTestApp',
  defaultWidth: 640,
  defaultHeight: 480,
  category: 'test'
}

describe('useDesktopStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  // ── Initial state ──────────────────────────────────────────────
  describe('initial state', () => {
    it('has one default virtual desktop', () => {
      const store = useDesktopStore()
      expect(store.virtualDesktops).toHaveLength(1)
      expect(store.virtualDesktops[0]?.id).toBe('desktop-1')
    })

    it('defaults to dark theme', () => {
      const store = useDesktopStore()
      expect(store.theme).toBe('dark')
    })

    it('defaults to ja locale', () => {
      const store = useDesktopStore()
      expect(store.locale).toBe('ja')
    })

    it('defaults to system font', () => {
      const store = useDesktopStore()
      expect(store.font).toBe('system')
    })

    it('defaults to violet primaryColor', () => {
      const store = useDesktopStore()
      expect(store.primaryColor).toBe('violet')
    })

    it('starts with no windows', () => {
      const store = useDesktopStore()
      expect(store.windows).toHaveLength(0)
    })
  })

  // ── registerApp ────────────────────────────────────────────────
  describe('registerApp', () => {
    it('registers a new app', () => {
      const store = useDesktopStore()
      store.registerApp(mockApp)
      expect(store.apps).toHaveLength(1)
      expect(store.apps[0]?.id).toBe('test-app')
    })

    it('does not register the same app twice', () => {
      const store = useDesktopStore()
      store.registerApp(mockApp)
      store.registerApp(mockApp)
      expect(store.apps).toHaveLength(1)
    })
  })

  // ── openWindow / closeWindow ───────────────────────────────────
  describe('openWindow / closeWindow', () => {
    it('opens a window and returns its id', () => {
      const store = useDesktopStore()
      store.registerApp(mockApp)
      const id = store.openWindow(mockApp)
      expect(typeof id).toBe('string')
      expect(store.windows).toHaveLength(1)
      expect(store.windows[0]?.id).toBe(id)
    })

    it('window inherits app defaults', () => {
      const store = useDesktopStore()
      store.registerApp(mockApp)
      const id = store.openWindow(mockApp)
      const win = store.windows.find(w => w.id === id)
      expect(win?.appId).toBe('test-app')
      expect(win?.width).toBe(640)
      expect(win?.height).toBe(480)
      expect(win?.isMinimized).toBe(false)
      expect(win?.isMaximized).toBe(false)
    })

    it('option overrides are applied', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp, { x: 100, y: 200 })
      const win = store.windows.find(w => w.id === id)
      expect(win?.x).toBe(100)
      expect(win?.y).toBe(200)
    })

    it('closes a window by id', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      store.closeWindow(id)
      expect(store.windows).toHaveLength(0)
    })

    it('closing a non-existent id is a no-op', () => {
      const store = useDesktopStore()
      expect(() => store.closeWindow('non-existent')).not.toThrow()
    })
  })

  // ── minimizeWindow / restoreWindow ─────────────────────────────
  describe('minimizeWindow / restoreWindow', () => {
    it('minimizes a window', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      store.minimizeWindow(id)
      expect(store.windows.find(w => w.id === id)?.isMinimized).toBe(true)
    })

    it('restores a minimized window', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      store.minimizeWindow(id)
      store.restoreWindow(id)
      expect(store.windows.find(w => w.id === id)?.isMinimized).toBe(false)
    })
  })

  // ── toggleMaximize ─────────────────────────────────────────────
  describe('toggleMaximize', () => {
    it('maximizes a normal window', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      store.toggleMaximize(id)
      expect(store.windows.find(w => w.id === id)?.isMaximized).toBe(true)
    })

    it('saves pre-maximize bounds', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp, { x: 50, y: 60, width: 400, height: 300 })
      store.toggleMaximize(id)
      const win = store.windows.find(w => w.id === id)
      expect(win?.preMaximize).toEqual({ x: 50, y: 60, width: 400, height: 300 })
    })

    it('restores bounds on second toggle', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp, { x: 50, y: 60, width: 400, height: 300 })
      store.toggleMaximize(id)
      store.toggleMaximize(id)
      const win = store.windows.find(w => w.id === id)
      expect(win?.isMaximized).toBe(false)
      expect(win?.x).toBe(50)
      expect(win?.y).toBe(60)
      expect(win?.width).toBe(400)
      expect(win?.height).toBe(300)
    })
  })

  // ── focusWindow / updateWindowBounds ──────────────────────────
  describe('focusWindow / updateWindowBounds', () => {
    it('increases zIndex on focus', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      const before = store.windows.find(w => w.id === id)?.zIndex ?? 0
      store.focusWindow(id)
      const after = store.windows.find(w => w.id === id)?.zIndex ?? 0
      expect(after).toBeGreaterThan(before)
    })

    it('updates position bounds', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      store.updateWindowBounds(id, { x: 300, y: 400 })
      const win = store.windows.find(w => w.id === id)
      expect(win?.x).toBe(300)
      expect(win?.y).toBe(400)
    })

    it('updates size bounds', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      store.updateWindowBounds(id, { width: 800, height: 600 })
      const win = store.windows.find(w => w.id === id)
      expect(win?.width).toBe(800)
      expect(win?.height).toBe(600)
    })
  })

  // ── getters ────────────────────────────────────────────────────
  describe('getters', () => {
    it('activeWindows returns windows on active virtual desktop', () => {
      const store = useDesktopStore()
      store.openWindow(mockApp)
      expect(store.activeWindows).toHaveLength(1)
    })

    it('visibleWindows excludes minimized windows', () => {
      const store = useDesktopStore()
      const id = store.openWindow(mockApp)
      expect(store.visibleWindows).toHaveLength(1)
      store.minimizeWindow(id)
      expect(store.visibleWindows).toHaveLength(0)
    })

    it('topWindow returns the window with highest zIndex', () => {
      const store = useDesktopStore()
      const id1 = store.openWindow(mockApp)
      const id2 = store.openWindow(mockApp)
      store.focusWindow(id1)
      expect(store.topWindow?.id).toBe(id1)
      store.focusWindow(id2)
      expect(store.topWindow?.id).toBe(id2)
    })
  })

  // ── virtual desktops ──────────────────────────────────────────
  describe('virtual desktops', () => {
    it('adds a virtual desktop', () => {
      const store = useDesktopStore()
      store.addVirtualDesktop()
      expect(store.virtualDesktops).toHaveLength(2)
    })

    it('switches virtual desktop', () => {
      const store = useDesktopStore()
      store.addVirtualDesktop()
      const second = store.virtualDesktops[1]
      if (!second) throw new Error('no second desktop')
      store.switchVirtualDesktop(second.id)
      expect(store.activeVirtualDesktopId).toBe(second.id)
    })

    it('removes a virtual desktop and its windows', () => {
      const store = useDesktopStore()
      store.addVirtualDesktop()
      const second = store.virtualDesktops[1]
      if (!second) throw new Error('no second desktop')
      store.switchVirtualDesktop(second.id)
      store.openWindow(mockApp)
      store.removeVirtualDesktop(second.id)
      expect(store.virtualDesktops).toHaveLength(1)
      expect(store.windows).toHaveLength(0)
    })

    it('cannot remove the last virtual desktop', () => {
      const store = useDesktopStore()
      store.removeVirtualDesktop('desktop-1')
      expect(store.virtualDesktops).toHaveLength(1)
    })

    it('switches to first desktop when active desktop is removed', () => {
      const store = useDesktopStore()
      store.addVirtualDesktop()
      const second = store.virtualDesktops[1]
      if (!second) throw new Error('no second desktop')
      store.switchVirtualDesktop(second.id)
      store.removeVirtualDesktop(second.id)
      expect(store.activeVirtualDesktopId).toBe('desktop-1')
    })

    it('renames a virtual desktop', () => {
      const store = useDesktopStore()
      store.renameVirtualDesktop('desktop-1', 'Work Space')
      expect(store.virtualDesktops[0]?.name).toBe('Work Space')
    })

    it('does not rename if name is whitespace only', () => {
      const store = useDesktopStore()
      store.renameVirtualDesktop('desktop-1', '   ')
      expect(store.virtualDesktops[0]?.name).toBe('Desktop 1')
    })

    it('moves window to another virtual desktop', () => {
      const store = useDesktopStore()
      store.addVirtualDesktop()
      const winId = store.openWindow(mockApp)
      const second = store.virtualDesktops[1]
      if (!second) throw new Error('no second desktop')

      store.moveWindowToDesktop(winId, second.id)
      const win = store.windows.find(w => w.id === winId)
      expect(win?.virtualDesktopId).toBe(second.id)
    })

    it('does not move window if target desktop does not exist', () => {
      const store = useDesktopStore()
      const winId = store.openWindow(mockApp)
      store.moveWindowToDesktop(winId, 'non-existent-desktop')
      const win = store.windows.find(w => w.id === winId)
      expect(win?.virtualDesktopId).toBe('desktop-1')
    })

    it('calculates slideDirection correctly when switching desktops', () => {
      const store = useDesktopStore()
      store.addVirtualDesktop()
      store.addVirtualDesktop()
      const d1 = store.virtualDesktops[0]!
      const d2 = store.virtualDesktops[1]!
      const d3 = store.virtualDesktops[2]!

      // switch 1 -> 2 (right)
      store.switchVirtualDesktop(d2.id)
      expect(store.slideDirection).toBe('right')

      // switch 2 -> 3 (right)
      store.switchVirtualDesktop(d3.id)
      expect(store.slideDirection).toBe('right')

      // switch 3 -> 1 (left)
      store.switchVirtualDesktop(d1.id)
      expect(store.slideDirection).toBe('left')
    })

    it('switches to next and prev desktop', () => {
      const store = useDesktopStore()
      store.addVirtualDesktop()
      store.addVirtualDesktop()
      const d2 = store.virtualDesktops[1]!

      store.switchToNextDesktop()
      expect(store.activeVirtualDesktopId).toBe(d2.id)

      store.switchToPrevDesktop()
      expect(store.activeVirtualDesktopId).toBe('desktop-1')
    })

    it('sets showTopVDesktopBar', () => {
      const store = useDesktopStore()
      expect(store.showTopVDesktopBar).toBe(true)
      store.setShowTopVDesktopBar(false)
      expect(store.showTopVDesktopBar).toBe(false)
    })
  })

  // ── theme / locale / font / primaryColor ──────────────────────
  describe('setTheme / setLocale / setFont / setPrimaryColor', () => {
    it('sets light theme', () => {
      const store = useDesktopStore()
      store.setTheme('light')
      expect(store.theme).toBe('light')
    })

    it('sets locale to en', () => {
      const store = useDesktopStore()
      store.setLocale('en')
      expect(store.locale).toBe('en')
    })

    it('sets font to mono', () => {
      const store = useDesktopStore()
      store.setFont('mono')
      expect(store.font).toBe('mono')
    })

    it('sets primaryColor', () => {
      const store = useDesktopStore()
      store.setPrimaryColor('blue')
      expect(store.primaryColor).toBe('blue')
    })
  })

  // ── wallpaper settings ─────────────────────────────────────────
  describe('wallpaper settings', () => {
    it('sets wallpaper id or url', () => {
      const store = useDesktopStore()
      store.setWallpaper('gradient-sunset')
      expect(store.wallpaper).toBe('gradient-sunset')
      store.setWallpaper('https://example.com/custom.jpg')
      expect(store.wallpaper).toBe('https://example.com/custom.jpg')
    })

    it('sets wallpaper fit mode', () => {
      const store = useDesktopStore()
      expect(store.wallpaperFit).toBe('cover')
      store.setWallpaperFit('contain')
      expect(store.wallpaperFit).toBe('contain')
      store.setWallpaperFit('center')
      expect(store.wallpaperFit).toBe('center')
      store.setWallpaperFit('fill')
      expect(store.wallpaperFit).toBe('fill')
    })

    it('sets wallpaper brightness within 50 to 150 range', () => {
      const store = useDesktopStore()
      expect(store.wallpaperBrightness).toBe(100)
      store.setWallpaperBrightness(120)
      expect(store.wallpaperBrightness).toBe(120)
      store.setWallpaperBrightness(30)
      expect(store.wallpaperBrightness).toBe(50)
      store.setWallpaperBrightness(200)
      expect(store.wallpaperBrightness).toBe(150)
    })

    it('sets wallpaper blur within 0 to 20 range', () => {
      const store = useDesktopStore()
      expect(store.wallpaperBlur).toBe(0)
      store.setWallpaperBlur(10)
      expect(store.wallpaperBlur).toBe(10)
      store.setWallpaperBlur(-5)
      expect(store.wallpaperBlur).toBe(0)
      store.setWallpaperBlur(35)
      expect(store.wallpaperBlur).toBe(20)
    })
  })

  // ── dynamic apps & taskbar pinning ─────────────────────────────
  describe('dynamic apps and taskbar pinning', () => {
    it('registers, updates, and unregisters dynamic apps while protecting built-ins', () => {
      const store = useDesktopStore()
      store.registerApp(mockApp)

      // Dynamic registration cannot collide with or overwrite a built-in app
      expect(store.registerApp({ ...mockApp, origin: 'dynamic', name: 'Hijack' }, { replace: true })).toBe(false)
      expect(store.apps.find(a => a.id === 'test-app')?.name).toBe('Test App')

      // Cannot unregister built-in app
      expect(store.unregisterApp('test-app')).toBe(false)
      expect(store.apps.find(a => a.id === 'test-app')).toBeDefined()

      const dynApp: AppMeta = {
        id: 'webapp:demo-1',
        origin: 'dynamic',
        appType: 'web-app',
        name: 'Demo Web App',
        nameKey: '',
        icon: 'i-lucide-app-window',
        component: 'AppsBrowserWebApp',
        defaultWidth: 800,
        defaultHeight: 600,
        defaultArgs: { webAppId: 'demo-1' }
      }
      expect(store.registerApp(dynApp, { replace: true })).toBe(true)
      expect(store.apps.some(a => a.id === 'webapp:demo-1')).toBe(true)

      // Replace updates dynamic app cleanly
      expect(store.registerApp({ ...dynApp, name: 'Updated Web App' }, { replace: true })).toBe(true)
      expect(store.apps.find(a => a.id === 'webapp:demo-1')?.name).toBe('Updated Web App')

      // Pin to taskbar and add to launcher folder, then verify unregister cleans all references
      store.pinAppToTaskbar('webapp:demo-1')
      store.pinAppToTaskbar('webapp:demo-1') // deduped
      expect(store.pinnedAppIds).toEqual(['webapp:demo-1'])
      store.createLauncherFolder('My Apps')
      const folderId = store.launcherFolders[0]!.id
      store.addAppToFolder(folderId, 'webapp:demo-1')
      store.addAppToFolder(folderId, 'test-app')

      const winId = store.openWindow(store.apps.find(a => a.id === 'webapp:demo-1')!)
      expect(store.getWindowById(winId)?.args).toEqual({ webAppId: 'demo-1' })

      expect(store.unregisterApp('webapp:demo-1')).toBe(true)
      expect(store.apps.some(a => a.id === 'webapp:demo-1')).toBe(false)
      expect(store.pinnedAppIds).toEqual([])
      expect(store.launcherFolders[0]?.appIds).toEqual(['test-app'])
    })
  })
})
