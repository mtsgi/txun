import { resetting } from '../utils/reset-gate'
import { defineStore } from 'pinia'
import type { IntentRule } from '../utils/intent'
import { windowCloseCoordinator } from '../utils/window-close'
import type { WindowCloseGuard } from '../utils/window-close'
import { clampPosition } from '../utils/window-manager'
import type { TaskbarInsets } from '../utils/window-manager'

/** ウィンドウ一つ分の状態を表すインターフェース */
export interface WindowState {
  /** ウィンドウ固有の ID */
  id: string
  /** 対応アプリの ID */
  appId: string
  /** ウィンドウタイトル */
  title: string
  /** i18n キー（存在する場合は title より優先して翻訳に使用） */
  nameKey?: string
  /** アイコンクラス名 */
  icon: string
  /** ウィンドウアイコン（画像 Data URL 等。未指定時は icon を使用） */
  iconUrl?: string
  /** ウィンドウアクセント色（検証済み hex カラー） */
  themeColor?: string
  /** 左端の X 座標（px） */
  x: number
  /** 上端の Y 座標（px） */
  y: number
  /** 幅（px） */
  width: number
  /** 高さ（px） */
  height: number
  /** z-index 層
順値 */
  zIndex: number
  /** 最小化中かどうか */
  isMinimized: boolean
  /** 最大化中かどうか */
  isMaximized: boolean
  /** 所属する仮想デスクトップの ID */
  virtualDesktopId: string
  /** 最大化前のウィンドウ境界（復元用） */
  preMaximize?: { x: number, y: number, width: number, height: number }
  /** ウィンドウに渡される任意の起動引数 */
  args?: Record<string, unknown>
}

/** 仮想デスクトップのメタデータを表すインターフェース */
export interface VirtualDesktop {
  /** 仮想デスクトップ固有の ID */
  id: string
  /** 仮想デスクトップ表示名 */
  name: string
}

/**
 * アプリアイコン背景色に使用できる Tailwind カラー名
 * main.css の @theme static に対応する変数を宣言済みの色のみ指定可能
 */
export type AppIconColor
  = | 'red' | 'orange' | 'amber' | 'yellow' | 'lime'
    | 'green' | 'emerald' | 'teal' | 'cyan' | 'sky'
    | 'blue' | 'indigo' | 'violet' | 'purple' | 'fuchsia'
    | 'pink' | 'rose'
    | 'slate' | 'gray' | 'zinc' | 'neutral' | 'stone'

/** 設定画面等で表示するアプリ・サイト権限の状態サマリー。 */
export interface AppPermissionSummary {
  key: string
  label: Partial<Record<'en' | 'ja', string>>
  status: 'allowed' | 'blocked' | 'unavailable' | 'host-required'
  detail?: Partial<Record<'en' | 'ja', string>>
}

/** アプリが管理する追加の分離ストレージ領域（未登録サイトや解除後保持データ等）。 */
export interface AppExtraStorageScope {
  id: string
  storageKey: string
  label: string
  bytes: number
  clear?: (desktop: ReturnType<typeof useDesktopStore>) => Promise<boolean>
}

/** 動的アプリや共有ストレージを持つアプリが宣言する管理契約。 */
export interface AppStorageDescriptor {
  /** 重複計上防止・排他制御に使う正規化ストレージキー。 */
  storageKey?: string
  /** 他アプリと領域を共有しているか。 */
  shared?: boolean
  /** 共有先・管理制約の補足説明。 */
  sharedDescription?: Partial<Record<'en' | 'ja', string>>
  /** データ削除時の確認文言。 */
  clearWarning?: Partial<Record<'en' | 'ja', string>>
  /** データ領域の論理サイズ計測。 */
  measureData?: () => Promise<number>
  /** キャッシュ領域の論理サイズ計測。 */
  measureCache?: () => Promise<number>
  /** カスタムデータ削除（終了ガード・タブ間排他を含む）。 */
  clearData?: (desktop: ReturnType<typeof useDesktopStore>) => Promise<boolean>
  /** カスタムキャッシュ削除。 */
  clearCache?: () => Promise<void>
  /** 現在の権限サマリー一覧。 */
  permissions?: () => AppPermissionSummary[]
  /** 動的アプリの登録解除。 */
  unregister?: (options: { deleteSiteData: boolean }) => Promise<boolean>
  /** データ削除ボタンを有効にするか（未指定時は true）。 */
  canClearData?: boolean
  /** 登録解除時にデータ同時削除の選択を表示するか。 */
  canDeleteDataOnUnregister?: boolean
  /** 対象サイト等の補助情報ラベル。 */
  targetLabel?: string
  /** アプリ配下で管理される追加の独立ストレージ領域（未登録サイト・保持済みサイトデータ等）。 */
  extraScopes?: () => Promise<AppExtraStorageScope[]>
}

/** アプリの登録情報を表すインターフェース */
export interface AppMeta {
  /** Localized overview, with English fallback. */
  description?: Partial<Record<'en' | 'ja', string>>
  /** Import name and version directly from the layer package manifest. */
  package?: { name: string, version: string }
  developer?: string
  license?: string
  repository?: string
  website?: string
  documentation?: string
  /** 登録元（組み込み Layer は 'builtin'、実行時登録アプリは 'dynamic'） */
  origin?: 'builtin' | 'dynamic'
  /** 設定画面等で標準アプリと区別する種別 */
  appType?: 'standard' | 'web-app'
  /** アプリ固有の ID */
  id: string
  /** アプリ表示名（フォールバック用） */
  name: string
  /** アプリ表示名（i18n キー） */
  nameKey: string
  /** アイコンクラス名 */
  icon: string
  /** 画像アイコン URL（安全な data:image/... 等。未指定時は icon を使用） */
  iconUrl?: string
  /** テーマカラー（検証済み #hex カラー） */
  themeColor?: string
  /** アイコン背景色・タスクバーウィンドウボタン色（AppIconColor のいずれか、省略時は primary） */
  color?: AppIconColor
  /** Nuxt auto-import 名（コンポーネント名） */
  component: string
  /** ウィンドウのデフォルト幅（px） */
  defaultWidth: number
  /** ウィンドウのデフォルト高さ（px） */
  defaultHeight: number
  /** 複数インスタンスの起動を許可するかどうか（省略時は true） */
  multiInstance?: boolean
  /** アプリのカテゴリ（任意） */
  category?: string
  /** 通常起動時にウィンドウへ渡す既定の起動引数 */
  defaultArgs?: Record<string, unknown>
  /** Layer が宣言する Intent 受信能力。 */
  intents?: readonly IntentRule[]
  /** 共有ストレージ・権限・登録解除の管理契約。 */
  storage?: AppStorageDescriptor
}

/** アプリ全体で使用するフォント種別 */
export type AppFont = 'system' | 'sans' | 'mono' | 'serif' | 'inter' | 'poppins' | 'noto-sans-jp' | 'biz-ud-gothic' | 'zen-kaku-gothic-antique'

/** ボーダー半径の設定値 */
export type AppRadius = 'none' | 'sm' | 'md' | 'lg' | 'xl'

/** UI 全体のスケール設定値 */
export type AppUIScale = 'sm' | 'md' | 'lg'

/** ベースフォントサイズの設定値 */
export type AppFontSize = 'sm' | 'md' | 'lg' | 'xl'

/** タスクバーの表示位置 */
export type TaskbarPosition = 'top' | 'bottom' | 'left' | 'right'

/** タスクバーの大きさ */
export type TaskbarSize = 'sm' | 'md' | 'lg'

/** タスクリストのアイテム並び位置 */
export type TaskbarTaskAlign = 'start' | 'center' | 'end'

/** タスクリストのアイテム表示形式 */
export type TaskbarTaskDisplay = 'icon' | 'icon-label'

/** 時刻の表示形式（12時間表示 / 24時間表示） */
export type TimeFormat = '12h' | '24h'

/** ランチャーフォルダーを表すインターフェース */
export interface LauncherFolder {
  /** フォルダー固有の ID */
  id: string
  /** フォルダー表示名 */
  name: string
  /** フォルダーに含まれるアプリ ID の配列 */
  appIds: string[]
}

/** 壁紙のフィット方式 */
export type WallpaperFit = 'cover' | 'contain' | 'center' | 'fill'

/** デスクトップ全体の状態ツリーを表すインターフェース */
export interface DesktopState {
  /** 開いているウィンドウ一覧 */
  windows: WindowState[]
  /** 現在フォーカスされているウィンドウの ID（なければ null） */
  focusedWindowId: string | null
  /** 仮想デスクトップ一覧 */
  virtualDesktops: VirtualDesktop[]
  /** 現在アクティブな仮想デスクトップの ID */
  activeVirtualDesktopId: string
  /** 現在のテーマ */
  theme: 'light' | 'dark'
  /** 現在の言語 */
  locale: 'ja' | 'en'
  /** アプリ全体に適用するフォント */
  font: AppFont
  /** アクセントカラー名 */
  primaryColor: string
  /** 登録済みアプリ一覧 */
  apps: AppMeta[]
  /** 次に割り当てる z-index 値 */
  nextZIndex: number
  /** 壁紙プリセット ID または CSS 文字列 */
  wallpaper: string
  /** 壁紙のフィット方式 */
  wallpaperFit: WallpaperFit
  /** 壁紙の明るさ（50 - 150 %） */
  wallpaperBrightness: number
  /** 壁紙のぼかし（0 - 20 px） */
  wallpaperBlur: number
  /** ボーダー半径設定 */
  radius: AppRadius
  /** UI 全体のスケール設定 */
  uiScale: AppUIScale
  /** セーフエリア余白を有効にするかどうか */
  safeArea: boolean
  /** 背景の不透明度（0-100） */
  backgroundOpacity: number
  /** 背景のぼかし（backdrop-filter blur）を有効にするかどうか */
  backgroundBlur: boolean
  /** ベースフォントサイズ設定 */
  fontSize: AppFontSize
  /** ランチャーフォルダー一覧 */
  launcherFolders: LauncherFolder[]
  /** タスクバーにピン留めされたアプリ ID 一覧（正本） */
  pinnedAppIds: string[]
  /** タスクバーの表示位置 */
  taskbarPosition: TaskbarPosition
  /** タスクバーの大きさ */
  taskbarSize: TaskbarSize
  /** タスクリストのアイテム並び位置 */
  taskbarTaskAlign: TaskbarTaskAlign
  /** タスクリストのアイテム表示形式 */
  taskbarTaskDisplay: TaskbarTaskDisplay
  /** 時刻表示形式（12h / 24h） */
  timeFormat: TimeFormat
  /** 秒を表示するかどうか */
  showSeconds: boolean
  /** 仮想デスクトップ切り替え方向アニメーション用 */
  slideDirection: 'left' | 'right' | 'none'
  /** 画面上部ホバー式仮想デスクトップバーの表示設定 */
  showTopVDesktopBar: boolean
  /** カスタマイズ可能なキーボードショートカット */
  shortcuts: Record<string, string>
  closePresentation: number
}

export const useDesktopStore = defineStore('desktop', {
  state: (): DesktopState => ({
    windows: [],
    closePresentation: 0,
    focusedWindowId: null,
    virtualDesktops: [{ id: 'desktop-1', name: 'Desktop 1' }],
    activeVirtualDesktopId: 'desktop-1',
    theme: 'dark',
    locale: 'ja',
    font: 'system',
    primaryColor: 'violet',
    apps: [],
    nextZIndex: 100,
    wallpaper: 'gradient-default',
    wallpaperFit: 'cover',
    wallpaperBrightness: 100,
    wallpaperBlur: 0,
    radius: 'md',
    uiScale: 'md',
    safeArea: false,
    backgroundOpacity: 90,
    backgroundBlur: true,
    fontSize: 'md',
    launcherFolders: [],
    pinnedAppIds: [],
    taskbarPosition: 'bottom',
    taskbarSize: 'md',
    taskbarTaskAlign: 'start',
    taskbarTaskDisplay: 'icon-label',
    timeFormat: '24h',
    showSeconds: false,
    slideDirection: 'none',
    showTopVDesktopBar: true,
    shortcuts: {
      toggleOverview: 'Ctrl+Alt+ArrowUp',
      prevDesktop: 'Ctrl+Alt+ArrowLeft',
      nextDesktop: 'Ctrl+Alt+ArrowRight',
      toggleSpotlight: 'Ctrl+k',
      toggleLauncher: 'Alt+Space',
      toggleClipboardHistory: 'Meta+v',
      closeWindow: 'Alt+w',
      minimizeWindow: 'Alt+m',
      maximizeWindow: 'Alt+Enter'
    }
  }),

  getters: {
    /** 現在の仮想デスクトップに属するウィンドウ一覧（最小化を含む） */
    activeWindows: (state): WindowState[] =>
      state.windows.filter(w => w.virtualDesktopId === state.activeVirtualDesktopId),

    /** 現在の仮想デスクトップに属し、最小化されていないウィンドウ一覧 */
    visibleWindows: (state): WindowState[] =>
      state.windows.filter(
        w => w.virtualDesktopId === state.activeVirtualDesktopId && !w.isMinimized
      ),

    /** 現在最前面に表示されているウィンドウ（z-index 最大） */
    topWindow: (state): WindowState | undefined =>
      state.windows
        .filter(w => w.virtualDesktopId === state.activeVirtualDesktopId && !w.isMinimized)
        .reduce<WindowState | undefined>((max, w) => {
          if (!max || w.zIndex > max.zIndex) return w
          return max
        }, undefined),

    /** 指定 ID のウィンドウを取得する */
    getWindowById: state => (id: string): WindowState | undefined =>
      state.windows.find(w => w.id === id)
  },

  actions: {
    /**
     * アプリを新規ウィンドウとして開く。
     * @param app - 開くアプリのメタ情報
     * @param options - ウィンドウ状態の初期値上書き（任意）
     * @returns 生成したウィンドウの ID
     */
    openWindow(app: AppMeta, options?: Partial<WindowState>, forceNew = false): string {
      if (resetting(app.id) || (app.storage?.storageKey && resetting(app.storage.storageKey))) {
        throw new Error('App data reset in progress')
      }
      const mergedArgs = app.defaultArgs || options?.args
        ? { ...(app.defaultArgs ?? {}), ...(options?.args ?? {}) }
        : undefined
      if (!forceNew && app.multiInstance === false) {
        const existing = this.windows.find(
          w => w.appId === app.id && w.virtualDesktopId === this.activeVirtualDesktopId
        )
        if (existing) {
          if (mergedArgs) {
            existing.args = { ...existing.args, ...mergedArgs }
          }
          if (existing.isMinimized) {
            existing.isMinimized = false
          }
          this.focusWindow(existing.id)
          return existing.id
        }
      }

      const id = `window-${crypto.randomUUID()}`
      const zIndex = this.nextZIndex++
      let cascadeCount = 0
      for (const w of this.windows) {
        if (w.appId === app.id && w.virtualDesktopId === this.activeVirtualDesktopId) {
          cascadeCount++
        }
      }
      const offset = (cascadeCount % 8) * 30

      this.windows.push({
        id,
        appId: app.id,
        title: app.name,
        nameKey: app.nameKey || undefined,
        icon: app.icon,
        iconUrl: app.iconUrl,
        themeColor: app.themeColor,
        x: 80 + offset,
        y: 40 + offset,
        width: app.defaultWidth,
        height: app.defaultHeight,
        zIndex,
        isMinimized: false,
        isMaximized: false,
        virtualDesktopId: this.activeVirtualDesktopId,
        ...options,
        ...(mergedArgs ? { args: mergedArgs } : {})
      })
      this.focusedWindowId = id
      return id
    },

    registerCloseGuard(id: string, guard: WindowCloseGuard): () => void {
      const { guards } = windowCloseCoordinator(this)
      guards.set(id, guard)
      return () => {
        if (guards.get(id) === guard) guards.delete(id)
      }
    },

    hasCloseGuard(id: string): boolean {
      return windowCloseCoordinator(this).guards.has(id)
    },

    /**
     * 指定 ID のウィンドウを閉じる。
     * @param id - 閉じるウィンドウの ID
     */
    closeWindow(id: string): Promise<boolean> {
      return this.closeWindows([id])
    },

    /** Close the named windows as one request only after all applicable guards approve. */
    closeWindows(ids: readonly string[]): Promise<boolean> {
      const requested = [...new Set(ids)].sort()
      return windowCloseCoordinator(this).request({
        key: 'windows:' + JSON.stringify(requested),
        targets: () => {
          const current = requested.filter(id => this.getWindowById(id))
          return current.length ? current : undefined
        },
        present: this.presentCloseWindow,
        remove: (closed) => {
          this.windows = this.windows.filter(window => !closed.includes(window.id))
          if (this.focusedWindowId && closed.includes(this.focusedWindowId)) this.focusedWindowId = null
        }
      })
    },

    presentCloseWindow(id: string): void {
      const window = this.getWindowById(id)
      if (!window) return
      this.switchVirtualDesktop(window.virtualDesktopId)
      this.restoreWindow(id)
      this.closePresentation++
    },

    /**
     * 指定 ID のウィンドウを最小化する。
     * @param id - 最小化するウィンドウの ID
     */
    minimizeWindow(id: string): void {
      const w = this.windows.find(w => w.id === id)
      if (w) w.isMinimized = true
      if (this.focusedWindowId === id) this.focusedWindowId = null
    },

    /**
     * 指定 ID のウィンドウを最小化から復元し、フォーカスする。
     * @param id - 復元するウィンドウの ID
     */
    restoreWindow(id: string): void {
      const w = this.windows.find(w => w.id === id)
      if (w) {
        w.isMinimized = false
        this.focusWindow(id)
      }
    },

    /**
     * 指定 ID のウィンドウの最大化状態をトグルする。
     * 最大化中は preMaximize に復元用境界を保存する。
     * @param id - 最大化をトグルするウィンドウの ID
     */
    toggleMaximize(id: string, screenWidth = 1280, screenHeight = 720, taskbarHeight = 48, taskbarInsets?: TaskbarInsets): void {
      const w = this.windows.find(w => w.id === id)
      if (!w) return
      if (w.isMaximized) {
        if (w.preMaximize) {
          const clamped = clampPosition(
            { x: w.preMaximize.x, y: w.preMaximize.y, width: w.preMaximize.width, height: w.preMaximize.height },
            screenWidth, screenHeight, taskbarHeight, 60, taskbarInsets
          )
          w.x = clamped.x
          w.y = clamped.y
          w.width = w.preMaximize.width
          w.height = w.preMaximize.height
          w.preMaximize = undefined
        }
        w.isMaximized = false
      } else {
        w.preMaximize = { x: w.x, y: w.y, width: w.width, height: w.height }
        w.isMaximized = true
      }
    },

    /**
     * 指定 ID のウィンドウにフォーカスし、z-index を最前面に割り当てる。
     * @param id - フォーカスするウィンドウの ID
     */
    focusWindow(id: string): void {
      const w = this.windows.find(w => w.id === id)
      if (w) {
        w.zIndex = this.nextZIndex++
        this.focusedWindowId = id
      }
    },

    /**
     * 指定 ID のウィンドウの位置・サイズを更新する。
     * @param id - 更新対象のウィンドウ ID
     * @param bounds - 上書きする境界プロパティ
     */
    updateWindowBounds(
      id: string,
      bounds: Partial<Pick<WindowState, 'x' | 'y' | 'width' | 'height'>>
    ): void {
      const w = this.windows.find(w => w.id === id)
      if (w) Object.assign(w, bounds)
    },

    /**
     * 現在のアクティブな仮想デスクトップに属するすべてのウィンドウを最小化する。
     */
    minimizeAllWindows(): void {
      this.windows
        .filter(w => w.virtualDesktopId === this.activeVirtualDesktopId)
        .forEach((w) => {
          w.isMinimized = true
        })
      this.focusedWindowId = null
    },

    /**
     * 現在のアクティブな仮想デスクトップに属するすべてのウィンドウを復元する。
     */
    restoreAllWindows(): void {
      this.windows
        .filter(w => w.virtualDesktopId === this.activeVirtualDesktopId)
        .forEach((w) => {
          w.isMinimized = false
        })
      if (this.topWindow) {
        this.focusWindow(this.topWindow.id)
      }
    },

    /**
     * デスクトップ表示（全最小化）と全ウィンドウ復元をトグルする。
     */
    toggleShowDesktop(): void {
      const activeWins = this.windows.filter(w => w.virtualDesktopId === this.activeVirtualDesktopId)
      const hasVisible = activeWins.some(w => !w.isMinimized)
      if (hasVisible) {
        this.minimizeAllWindows()
      } else {
        this.restoreAllWindows()
      }
    },

    /** 新しい仮想デスクトップを追加する。 */
    addVirtualDesktop(): void {
      const id = `desktop-${Date.now()}`
      this.virtualDesktops.push({ id, name: `Desktop ${this.virtualDesktops.length + 1}` })
    },

    /**
     * 指定 ID の仮想デスクトップを削除する。
     * 最後の 1 つの仮想デスクトップは削除できない。
     * 削除対象のデスクトップに属するウィンドウは全閉じされる。
     * @param id - 削除する仮想デスクトップの ID
     */
    removeVirtualDesktop(id: string): Promise<boolean> {
      return windowCloseCoordinator(this).request({
        key: `desktop:${id}`,
        targets: () => this.virtualDesktops.length > 1 && this.virtualDesktops.some(desktop => desktop.id === id)
          ? this.windows.filter(window => window.virtualDesktopId === id).map(window => window.id)
          : undefined,
        present: this.presentCloseWindow,
        remove: (ids) => {
          this.windows = this.windows.filter(window => !ids.includes(window.id))
          if (this.focusedWindowId && ids.includes(this.focusedWindowId)) this.focusedWindowId = null
          this.virtualDesktops = this.virtualDesktops.filter(desktop => desktop.id !== id)
          if (this.activeVirtualDesktopId === id) {
            const remaining = this.virtualDesktops[0]
            if (remaining) this.activeVirtualDesktopId = remaining.id
          }
        }
      })
    },

    /**
     * 指定 ID の仮想デスクトップの名前を変更する。
     * @param id - 変更対象の仮想デスクトップ ID
     * @param name - 新しい表示名
     */
    renameVirtualDesktop(id: string, name: string): void {
      const trimmed = name.trim()
      if (!trimmed) return
      const target = this.virtualDesktops.find(d => d.id === id)
      if (target) {
        target.name = trimmed
      }
    },

    /**
     * 指定ウィンドウを別の仮想デスクトップに移動する。
     * @param windowId - 移動対象のウィンドウ ID
     * @param targetDesktopId - 移動先の仮想デスクトップ ID
     */
    moveWindowToDesktop(windowId: string, targetDesktopId: string): void {
      if (!this.virtualDesktops.some(d => d.id === targetDesktopId)) return
      const win = this.windows.find(w => w.id === windowId)
      if (win) {
        win.virtualDesktopId = targetDesktopId
      }
    },

    /**
     * 指定 ID の仮想デスクトップに切り替える。
     * @param id - 切り替え先の仮想デスクトップの ID
     */
    switchVirtualDesktop(id: string): void {
      if (id === this.activeVirtualDesktopId) return
      const currentIdx = this.virtualDesktops.findIndex(d => d.id === this.activeVirtualDesktopId)
      const targetIdx = this.virtualDesktops.findIndex(d => d.id === id)
      if (targetIdx !== -1) {
        this.slideDirection = targetIdx > currentIdx ? 'right' : 'left'
        this.activeVirtualDesktopId = id
      }
    },

    /** 次の仮想デスクトップに切り替える（あれば）。 */
    switchToNextDesktop(): void {
      const currentIdx = this.virtualDesktops.findIndex(d => d.id === this.activeVirtualDesktopId)
      if (currentIdx !== -1 && currentIdx < this.virtualDesktops.length - 1) {
        const next = this.virtualDesktops[currentIdx + 1]
        if (next) this.switchVirtualDesktop(next.id)
      }
    },

    /** 前の仮想デスクトップに切り替える（あれば）。 */
    switchToPrevDesktop(): void {
      const currentIdx = this.virtualDesktops.findIndex(d => d.id === this.activeVirtualDesktopId)
      if (currentIdx > 0) {
        const prev = this.virtualDesktops[currentIdx - 1]
        if (prev) this.switchVirtualDesktop(prev.id)
      }
    },

    /**
     * 画面上部ホバー式仮想デスクトップバーの表示設定を変更する。
     * @param show - 表示するかどうか
     */
    setShowTopVDesktopBar(show: boolean): void {
      this.showTopVDesktopBar = show
    },

    /**
     * ショートカットキーを設定する。
     * @param action - アクションID
     * @param keyCombo - キーコンビネーション文字列
     */
    setShortcut(action: string, keyCombo: string): void {
      this.shortcuts = {
        ...this.shortcuts,
        [action]: keyCombo
      }
    },

    /**
     * すべてのショートカットキーを設定する。
     * @param shortcuts - ショートカットのマップ
     */
    setShortcuts(shortcuts: Record<string, string>): void {
      this.shortcuts = {
        ...this.shortcuts,
        ...shortcuts
      }
    },

    /**
     * 指定ショートカットをデフォルト値にリセットする。
     * @param action - アクションID
     */
    resetShortcut(action: string): void {
      const DEFAULT_SHORTCUTS: Record<string, string> = {
        toggleOverview: 'Ctrl+Alt+ArrowUp',
        prevDesktop: 'Ctrl+Alt+ArrowLeft',
        nextDesktop: 'Ctrl+Alt+ArrowRight',
        toggleSpotlight: 'Ctrl+k',
        toggleLauncher: 'Alt+Space',
        toggleClipboardHistory: 'Meta+v',
        closeWindow: 'Alt+w',
        minimizeWindow: 'Alt+m',
        maximizeWindow: 'Alt+Enter'
      }
      if (DEFAULT_SHORTCUTS[action]) {
        this.setShortcut(action, DEFAULT_SHORTCUTS[action])
      }
    },

    /**
     * すべてのショートカットをデフォルト値にリセットする。
     */
    resetShortcuts(): void {
      this.shortcuts = {
        toggleOverview: 'Ctrl+Alt+ArrowUp',
        prevDesktop: 'Ctrl+Alt+ArrowLeft',
        nextDesktop: 'Ctrl+Alt+ArrowRight',
        toggleSpotlight: 'Ctrl+k',
        toggleLauncher: 'Alt+Space',
        toggleClipboardHistory: 'Meta+v',
        closeWindow: 'Alt+w',
        minimizeWindow: 'Alt+m',
        maximizeWindow: 'Alt+Enter'
      }
    },

    /**
     * テーマを切り替える。
     * @param theme - 切り替え先のテーマ
     */
    setTheme(theme: 'light' | 'dark'): void {
      this.theme = theme
    },

    /**
     * 表示言語を切り替える。
     * @param locale - 切り替え先のロケール
     */
    setLocale(locale: 'ja' | 'en'): void {
      this.locale = locale
    },

    /**
     * アプリ全体のフォントを切り替える。
     * @param font - 切り替え先のフォント種別
     */
    setFont(font: AppFont): void {
      this.font = font
    },

    /**
     * アクセントカラーを変更する。
     * @param color - 変更先のカラー名（Nuxt UI のカラートークン）
     */
    setPrimaryColor(color: string): void {
      this.primaryColor = color
    },

    /**
     * 壁紙を変更する。
     * @param wallpaper - 壁紙プリセット ID または画像 URL
     */
    setWallpaper(wallpaper: string): void {
      this.wallpaper = wallpaper
    },

    /**
     * 壁紙のフィット方式を変更する。
     * @param fit - フィット方式 ('cover' | 'contain' | 'center' | 'fill')
     */
    setWallpaperFit(fit: WallpaperFit): void {
      this.wallpaperFit = fit
    },

    /**
     * 壁紙の明るさを変更する。
     * @param brightness - 明るさ（50 - 150 %）
     */
    setWallpaperBrightness(brightness: number): void {
      this.wallpaperBrightness = Math.max(50, Math.min(150, brightness))
    },

    /**
     * 壁紙のぼかしを変更する。
     * @param blur - ぼかし（0 - 20 px）
     */
    setWallpaperBlur(blur: number): void {
      this.wallpaperBlur = Math.max(0, Math.min(20, blur))
    },

    /**
     * ボーダー半径設定を変更する。
     * @param radius - 変更先の半径設定値
     */
    setRadius(radius: AppRadius): void {
      this.radius = radius
    },

    /**
     * UI 全体のスケールを変更する。
     * @param scale - 変更先のスケール設定値
     */
    setUIScale(scale: AppUIScale): void {
      this.uiScale = scale
    },

    /**
     * セーフエリア余白の有効/無効を切り替える。
     * @param enabled - true で有効化
     */
    setSafeArea(enabled: boolean): void {
      this.safeArea = enabled
    },

    /**
     * 背景の不透明度を変更する（0-100）。
     * @param opacity - 変更先の不透明度（0-100 の整数）
     */
    setBackgroundOpacity(opacity: number): void {
      this.backgroundOpacity = Math.max(0, Math.min(100, opacity))
    },

    /**
     * 背景のぼかしエフェクト（backdrop-filter blur）の有効/無効を切り替える。
     * @param enabled - true で有効化
     */
    setBackgroundBlur(enabled: boolean): void {
      this.backgroundBlur = enabled
    },

    /**
     * ベースフォントサイズを変更する。
     * @param size - 変更先のフォントサイズ設定値
     */
    setFontSize(size: AppFontSize): void {
      this.fontSize = size
    },

    /**
     * タスクバーの表示位置を変更する。
     * @param position - 変更先の表示位置
     */
    setTaskbarPosition(position: TaskbarPosition): void {
      this.taskbarPosition = position
    },

    /**
     * タスクバーの大きさを変更する。
     * @param size - 変更先の大きさ設定値
     */
    setTaskbarSize(size: TaskbarSize): void {
      this.taskbarSize = size
    },

    /**
     * タスクリストのアイテム並び位置を変更する。
     * @param align - 変更先の並び位置設定値
     */
    setTaskbarTaskAlign(align: TaskbarTaskAlign): void {
      this.taskbarTaskAlign = align
    },

    /**
     * タスクリストのアイテム表示形式を変更する。
     * @param display - 変更先の表示形式設定値
     */
    setTaskbarTaskDisplay(display: TaskbarTaskDisplay): void {
      this.taskbarTaskDisplay = display
    },

    /**
     * 時刻表示形式を変更する。
     * @param format - 変更先の形式（'12h' | '24h'）
     */
    setTimeFormat(format: TimeFormat): void {
      this.timeFormat = format
    },

    /**
     * 秒の表示有無を変更する。
     * @param show - true で秒を表示
     */
    setShowSeconds(show: boolean): void {
      this.showSeconds = show
    },

    /**
     * アプリをデスクトップに登録する。
     * 標準アプリ（origin !== 'dynamic'）を動的アプリで上書きすることはできない。
     * @param app - 登録するアプリのメタ情報
     * @param options - 既存動的アプリを置き換える場合は { replace: true }
     * @returns 登録または更新が行われた場合 true
     */
    registerApp(app: AppMeta, options?: { replace?: boolean }): boolean {
      if (!app.id || app.id.startsWith('@system/')) return false
      const idx = this.apps.findIndex(a => a.id === app.id)
      if (idx !== -1) {
        const existing = this.apps[idx]!
        if (!options?.replace) return false
        if (existing.origin !== 'dynamic' || app.origin !== 'dynamic') return false
        this.apps.splice(idx, 1, app)
        return true
      }
      this.apps.push(app)
      return true
    },

    /**
     * 動的登録されたアプリを解除し、ランチャーフォルダーおよびタスクバーピン留めから取り除く。
     * 標準アプリは解除できない。
     * @param id - 解除する動的アプリの ID
     * @returns 解除できた場合 true
     */
    unregisterApp(id: string): boolean {
      const idx = this.apps.findIndex(a => a.id === id)
      if (idx === -1) return false
      if (this.apps[idx]?.origin !== 'dynamic') return false
      this.apps.splice(idx, 1)
      for (const folder of this.launcherFolders) {
        const fIdx = folder.appIds.indexOf(id)
        if (fIdx !== -1) folder.appIds.splice(fIdx, 1)
      }
      this.pinnedAppIds = this.pinnedAppIds.filter(appId => appId !== id)
      return true
    },

    /** 指定アプリをタスクバーにピン留めする（pinnedAppIds が正本）。 */
    pinAppToTaskbar(appId: string): void {
      if (!this.apps.some(a => a.id === appId)) return
      if (!this.pinnedAppIds.includes(appId)) {
        this.pinnedAppIds = [...this.pinnedAppIds, appId]
      }
    },

    /** 指定アプリをタスクバーのピン留めから外す。 */
    unpinAppFromTaskbar(appId: string): void {
      if (this.pinnedAppIds.includes(appId)) {
        this.pinnedAppIds = this.pinnedAppIds.filter(id => id !== appId)
      }
    },

    /** タスクバーのピン留めアプリ ID 一覧を設定する（永続化復元用）。 */
    setPinnedAppIds(appIds: readonly string[]): void {
      const seen = new Set<string>()
      const next: string[] = []
      for (const id of appIds) {
        if (typeof id === 'string' && id && !seen.has(id)) {
          seen.add(id)
          next.push(id)
        }
      }
      this.pinnedAppIds = next
    },

    /**
     * 新しいランチャーフォルダーを作成する。
     * @param name - フォルダー表示名
     */
    createLauncherFolder(name: string): void {
      const id = `folder-${crypto.randomUUID()}`
      this.launcherFolders.push({ id, name, appIds: [] })
    },

    /**
     * ランチャーフォルダーの名前を変更する。
     * @param id - 変更対象のフォルダー ID
     * @param name - 新しい表示名
     */
    renameLauncherFolder(id: string, name: string): void {
      const folder = this.launcherFolders.find(f => f.id === id)
      if (folder) folder.name = name
    },

    /**
     * ランチャーフォルダーを削除する。
     * @param id - 削除するフォルダー ID
     */
    deleteLauncherFolder(id: string): void {
      const idx = this.launcherFolders.findIndex(f => f.id === id)
      if (idx !== -1) this.launcherFolders.splice(idx, 1)
    },

    /**
     * 指定フォルダーにアプリを追加する。既に含まれている場合は何もしない。
     * @param folderId - 追加先フォルダーの ID
     * @param appId - 追加するアプリの ID
     */
    addAppToFolder(folderId: string, appId: string): void {
      const folder = this.launcherFolders.find(f => f.id === folderId)
      if (folder && !folder.appIds.includes(appId)) {
        folder.appIds.push(appId)
      }
    },

    /**
     * 指定フォルダーからアプリを削除する。
     * @param folderId - 削除元フォルダーの ID
     * @param appId - 削除するアプリの ID
     */
    removeAppFromFolder(folderId: string, appId: string): void {
      const folder = this.launcherFolders.find(f => f.id === folderId)
      if (folder) {
        const idx = folder.appIds.indexOf(appId)
        if (idx !== -1) folder.appIds.splice(idx, 1)
      }
    }
  }
})
