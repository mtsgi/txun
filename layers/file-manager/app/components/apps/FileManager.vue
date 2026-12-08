<script setup lang="ts">
import type { FileRef, FileSystemChange, FileSystemEntry } from '#layers/txunos-core/app/stores/filesystem'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useClipboardStore, type ClipboardEntry } from '#layers/txunos-core/app/stores/clipboard'

import { sameFileRef } from '#layers/txunos-core/app/composables/useFileFavorites'
import { basenameFsPath, dirnameFsPath, isValidFsEntryName, joinFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { DesktopFileSystemError, mapFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import { downloadFile, exportZip } from '../../utils/file-export'
import { importDrop, importFileList, importHandle } from '../../utils/file-import'
import type { ImportItem } from '../../utils/file-import'

const props = defineProps<{ windowId: string }>()

const { t } = useI18n()
const { notify } = useDesktopNotification()
const fileSystem = useFileSystem()
const desktopStore = useDesktopStore()
const clipboardStore = useClipboardStore()
const { openApp } = useWindowManager()
const driveManager = useDriveManagement(props.windowId)
const dialog = useWindowDialog(props.windowId)
const toErrorMessage = useFileSystemMessages()
const favoriteStore = useFileFavorites()
const { favorites, legacy } = favoriteStore

// Interfaces
interface FileManagerTab {
  id: string
  current: FileRef
  backStack: FileRef[]
  forwardStack: FileRef[]
  selectedPaths: string[]
  searchQuery: string
  recursiveSearch: boolean
}

interface ClipboardState {
  type: 'copy' | 'cut'
  sources: FileRef[]
  historyId: string
}

// Persistent / Shared States
const clipboard = useState<ClipboardState | null>('file-manager-clipboard', () => null)

// UI States
const containerRef = ref<HTMLElement | null>(null)
const containerWidth = ref(800)
const isCompact = computed(() => containerWidth.value < 520)

const tabs = ref<FileManagerTab[]>([])
const activeTabId = ref<string>('')
const currentLayout = ref<'grid' | 'list'>('grid')
const showSidebar = ref(true)
const isLoading = ref(false)
const localError = ref<string | null>(null)
const fileInput = ref<HTMLInputElement>()
const folderInput = ref<HTMLInputElement>()
const importTarget = ref<FileRef>()
const transferring = ref(false)
const processedBytes = ref(0)
let transferController: AbortController | undefined
const conflict = ref<{ target: FileRef, canOverwrite: boolean }>()
const conflictName = ref('')
type ConflictChoice = 'overwrite' | 'skip' | 'rename' | 'cancel'
let resolveConflict: ((choice: ConflictChoice, name?: string) => void) | undefined

const driveKinds = ['internal', 'external'] as const
const expanded = reactive(new Set<string>())
const treeChildren = reactive(new Map<string, FileSystemEntry[]>())
const treeErrors = reactive(new Map<string, string>())
const treeVersions = new Map<string, number>()
const splitPanels = computed(() => showSidebar.value
  ? [
      { id: 'sidebar', slot: 'sidebar' as const, defaultSize: isCompact.value ? 40 : 28, minSize: 16, maxSize: 55 },
      { id: 'listing', slot: 'listing' as const, minSize: 40 }
    ]
  : [{ id: 'listing', slot: 'listing' as const, minSize: 40 }])

// Search states
const searchResults = ref<FileSystemEntry[]>([])
const isSearching = ref(false)

// Modals
const appChooserOpen = ref(false)
const targetFileForChooser = ref<FileSystemEntry | null>(null)
const propertiesOpen = ref(false)
const propertiesEntry = ref<FileSystemEntry | null>(null)

// Default App Associations
const DEFAULT_ASSOCIATIONS: Record<string, string> = {
  '.txt': 'text-editor',
  '.md': 'text-editor',
  '.json': 'text-editor',
  '.js': 'text-editor',
  '.ts': 'text-editor',
  '.html': 'text-editor',
  '.css': 'text-editor',
  '.scss': 'text-editor',
  '.png': 'image-viewer',
  '.jpg': 'image-viewer',
  '.jpeg': 'image-viewer',
  '.gif': 'image-viewer',
  '.webp': 'image-viewer',
  '.svg': 'image-viewer',
  '.bmp': 'image-viewer',
  '.ico': 'image-viewer',
  '.mp4': 'video-player',
  '.webm': 'video-player',
  '.ogg': 'video-player',
  '.mp3': 'music-player',
  '.wav': 'music-player',
  '.m4a': 'music-player'
}

// Computed Active Tab
const activeTab = computed(() => {
  return tabs.value.find(t => t.id === activeTabId.value) || tabs.value[0]
})

const current = computed(() => activeTab.value?.current)
const activeMount = computed(() => fileSystem.mounts.value.find(mount => mount.id === current.value?.mountId))

function mountLabel(id: string): string {
  return fileSystem.mounts.value.find(mount => mount.id === id)?.name ?? id
}

const breadcrumbLinks = computed(() => {
  if (!current.value) return []
  const parts = current.value.path.split('/').filter(Boolean)
  return [
    { label: mountLabel(current.value.mountId), onClick: () => goTo('/') },
    ...parts.map((part, i) => ({
      label: part,
      onClick: () => goTo('/' + parts.slice(0, i + 1).join('/'))
    }))
  ]
})

// Current folder entries
const entries = ref<FileSystemEntry[]>([])

const displayedEntries = computed(() => {
  const tab = activeTab.value
  if (!tab) return []
  if (!tab.searchQuery) return entries.value
  return tab.recursiveSearch
    ? searchResults.value
    : entries.value.filter(entry => entry.name.toLowerCase().includes(tab.searchQuery.toLowerCase()))
})

// Methods
function generateId(): string {
  return `tab-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
}

function isFavorite(target: FileRef): boolean {
  return favorites.value.some(item => sameFileRef(item, target))
}

function toggleFavorite(target: FileRef): void {
  const removing = isFavorite(target)
  favoriteStore.toggle(target)
  notify(t(removing ? 'apps.fileManager.unpinFromFavorites' : 'apps.fileManager.pinToFavorites'), { type: 'success' })
}

async function assignFavorite(path: string): Promise<void> {
  if (!current.value || !activeMount.value?.available) return
  const target = { mountId: current.value.mountId, path }
  if (!await dialog.confirm({
    title: t('apps.fileManager.favorites'),
    description: t('apps.fileManager.assignFavorite', { path, drive: mountLabel(target.mountId) })
  })) return
  try {
    if (!await fileSystem.exists(target)) throw new DesktopFileSystemError('NOT_FOUND', 'Favorite does not exist', path)
    favoriteStore.assign(target)
  } catch (error) {
    localError.value = toErrorMessage(error)
  }
}

function createTab(target: FileRef = current.value ?? { mountId: fileSystem.defaultMountId, path: '/' }): void {
  const newTab: FileManagerTab = {
    id: generateId(),
    current: { ...target },
    backStack: [],
    forwardStack: [],
    selectedPaths: [],
    searchQuery: '',
    recursiveSearch: false
  }
  tabs.value.push(newTab)
  activeTabId.value = newTab.id
}

function closeTab(id: string) {
  if (tabs.value.length <= 1) return
  const idx = tabs.value.findIndex(t => t.id === id)
  if (idx !== -1) {
    tabs.value.splice(idx, 1)
    if (activeTabId.value === id) {
      const nextTab = tabs.value[Math.max(0, idx - 1)]
      if (nextTab) {
        activeTabId.value = nextTab.id
      }
    }
  }
}

function duplicateTab(tab: FileManagerTab) {
  const newTab: FileManagerTab = {
    id: generateId(),
    current: { ...tab.current },
    selectedPaths: [...tab.selectedPaths],
    backStack: [...tab.backStack],
    forwardStack: [...tab.forwardStack],
    searchQuery: tab.searchQuery,
    recursiveSearch: tab.recursiveSearch
  }
  tabs.value.push(newTab)
  activeTabId.value = newTab.id
}

let listingVersion = 0
async function loadEntries(clear = true): Promise<void> {
  const version = ++listingVersion
  const target = current.value
  if (clear) {
    entries.value = []
    localError.value = null
  }
  if (!target || !activeMount.value?.available) {
    entries.value = []
    isLoading.value = false
    return
  }

  isLoading.value = clear
  try {
    const result = await fileSystem.listDirectory(target)
    if (version === listingVersion) entries.value = result
  } catch (error) {
    if (version === listingVersion) {
      localError.value = toErrorMessage(error)
      entries.value = []
    }
  } finally {
    if (version === listingVersion) isLoading.value = false
  }
}

let searchVersion = 0
async function performSearch(): Promise<void> {
  const version = ++searchVersion
  const tab = activeTab.value
  searchResults.value = []
  if (!tab?.recursiveSearch || !tab.searchQuery || !activeMount.value?.available) {
    isSearching.value = false
    return
  }
  const query = tab.searchQuery.toLowerCase()
  const results: FileSystemEntry[] = []

  async function visit(target: FileRef, depth: number): Promise<void> {
    if (depth > 5 || version !== searchVersion) return
    const contents = await fileSystem.listDirectory(target).catch(() => [])
    for (const entry of contents) {
      if (entry.name.toLowerCase().includes(query)) results.push(entry)
      if (entry.kind === 'directory') await visit(entry, depth + 1)
    }
  }

  isSearching.value = true
  try {
    await visit(tab.current, 1)
    if (version === searchVersion) searchResults.value = results
  } finally {
    if (version === searchVersion) isSearching.value = false
  }
}

function showLocation(tab: FileManagerTab, target: FileRef): void {
  tab.current = { mountId: target.mountId, path: target.path }
  tab.searchQuery = ''
  tab.selectedPaths = []
}

function navigateTo(target: FileRef): void {
  const tab = activeTab.value
  if (!tab || sameFileRef(tab.current, target)) return
  tab.backStack.push(tab.current)
  tab.forwardStack = []
  showLocation(tab, target)
}

function goTo(path: string): void {
  if (current.value) navigateTo({ ...current.value, path })
}

function goBack(): void {
  const tab = activeTab.value
  const previous = tab?.backStack.pop()
  if (!tab || !previous) return
  tab.forwardStack.push(tab.current)
  showLocation(tab, previous)
}

function goForward(): void {
  const tab = activeTab.value
  const next = tab?.forwardStack.pop()
  if (!tab || !next) return
  tab.backStack.push(tab.current)
  showLocation(tab, next)
}

function goUp(): void {
  if (current.value) goTo(dirnameFsPath(current.value.path))
}

function keyFor(target: FileRef): string {
  return JSON.stringify([target.mountId, target.path])
}

async function loadTree(target: FileRef): Promise<void> {
  const key = keyFor(target)
  const version = (treeVersions.get(key) ?? 0) + 1
  treeVersions.set(key, version)
  treeErrors.delete(key)
  try {
    const contents = await fileSystem.listDirectory(target)
    if (version === treeVersions.get(key)) treeChildren.set(key, contents.filter(entry => entry.kind === 'directory'))
  } catch (error) {
    if (version === treeVersions.get(key)) {
      treeChildren.delete(key)
      treeErrors.set(key, toErrorMessage(error))
    }
  }
}

function toggleTree(target: FileRef): void {
  const key = keyFor(target)
  if (expanded.has(key)) {
    expanded.delete(key)
  } else {
    expanded.add(key)
    void loadTree(target)
  }
}

function treeRows(mountId: string): { entry: FileSystemEntry, depth: number }[] {
  const rows: { entry: FileSystemEntry, depth: number }[] = []
  function walk(target: FileRef, depth: number): void {
    const key = keyFor(target)
    if (!expanded.has(key)) return
    for (const entry of treeChildren.get(key) ?? []) {
      rows.push({ entry, depth })
      walk(entry, depth + 1)
    }
  }
  walk({ mountId, path: '/' }, 1)
  return rows
}

async function selectTreeLocation(target: FileRef): Promise<void> {
  const mount = fileSystem.mounts.value.find(drive => drive.id === target.mountId)
  navigateTo(target)
  if (isCompact.value) showSidebar.value = false
  if (mount?.kind === 'external' && !mount.available) {
    try {
      await fileSystem.refreshPermission(mount.id)
    } catch (error) {
      localError.value = toErrorMessage(error)
    }
  }
}

function selectEntry(entry: FileSystemEntry, event: MouseEvent): void {
  const tab = activeTab.value
  if (!tab) return
  if (event.ctrlKey || event.metaKey || event.shiftKey) {
    tab.selectedPaths = tab.selectedPaths.includes(entry.path)
      ? tab.selectedPaths.filter(path => path !== entry.path)
      : [...tab.selectedPaths, entry.path]
  } else {
    tab.selectedPaths = [entry.path]
  }
}

function selection(entry?: FileSystemEntry): FileSystemEntry[] {
  const selected = activeTab.value?.selectedPaths ?? []
  if (entry && !selected.includes(entry.path)) return [entry]
  return displayedEntries.value.filter(item => selected.includes(item.path))
}

// File Launcher helper
function getAssociatedApp(path: string): string | null {
  const ext = '.' + path.split('.').pop()?.toLowerCase()
  return DEFAULT_ASSOCIATIONS[ext] || null
}

async function openFile(entry: FileSystemEntry, forceAppId?: string) {
  const appId = forceAppId || getAssociatedApp(entry.path)
  if (appId) {
    openApp(appId, { args: { path: entry.path, mountId: entry.mountId } })
  } else {
    showAppChooserModal(entry)
  }
}

async function handleDoubleClick(entry: FileSystemEntry) {
  if (entry.kind === 'directory') {
    navigateTo(entry)
  } else {
    await openFile(entry)
  }
}

function copySelection(entry: FileSystemEntry, type: ClipboardState['type']): void {
  const selected = selection(entry)
  const mountId = entry.mountId
  const sources = selected.filter(item => item.mountId === mountId).map(item => ({ mountId, path: item.path }))
  const history = clipboardStore.copyFiles(sources.map(item => item.path), { mountId, isCut: type === 'cut' })
  clipboard.value = { type, sources, historyId: history.id }
  notify(t(`apps.fileManager.${type}`), { type: 'success' })
}

function chooseConflict(target: FileRef, canOverwrite: boolean): Promise<{ choice: ConflictChoice, name?: string }> {
  conflictName.value = basenameFsPath(target.path)
  conflict.value = { target, canOverwrite }
  return new Promise((resolve) => {
    resolveConflict = (choice, name) => resolve({ choice, name })
  })
}

function finishConflict(choice: ConflictChoice): void {
  const resolve = resolveConflict
  resolveConflict = undefined
  conflict.value = undefined
  resolve?.(choice, choice === 'rename' ? conflictName.value : undefined)
}

async function withConflict(
  destination: FileRef,
  operation: (target: FileRef, overwrite: boolean) => Promise<void>,
  signal: AbortSignal
): Promise<'done' | 'skip' | 'cancel'> {
  let target = destination
  let overwrite = false
  while (true) {
    signal.throwIfAborted()
    try {
      await operation(target, overwrite)
      return 'done'
    } catch (error) {
      const code = mapFileSystemError(error).code
      if (code !== 'ALREADY_EXISTS' && code !== 'TYPE_CONFLICT') throw error
      const { choice, name } = await chooseConflict(target, code === 'ALREADY_EXISTS' && !overwrite)
      if (choice === 'skip' || choice === 'cancel') return choice
      overwrite = choice === 'overwrite'
      if (choice === 'rename' && name) target = { ...target, path: joinFsPath(dirnameFsPath(target.path), name) }
    }
  }
}

async function runTransfer(operation: (signal: AbortSignal, progress: (bytes: number) => void) => Promise<void>): Promise<void> {
  if (transferring.value) return
  const controller = new AbortController()
  transferController = controller
  transferring.value = true
  processedBytes.value = 0
  localError.value = null
  try {
    await operation(controller.signal, (bytes) => {
      processedBytes.value = bytes
    })
  } catch (error) {
    if (!controller.signal.aborted && mapFileSystemError(error).code !== 'CANCELLED') localError.value = toErrorMessage(error)
  } finally {
    transferring.value = false
    transferController = undefined
  }
}

async function handlePaste(clip = clipboard.value): Promise<void> {
  const base = current.value
  if (!clip || !base || !activeMount.value?.available) return
  await runTransfer(async (signal, progress) => {
    let bytes = 0
    for (const source of clip.sources) {
      const target = { ...base, path: joinFsPath(base.path, basenameFsPath(source.path)) }
      let size = 0
      const result = await withConflict(target, async (destination, overwrite) => {
        const operation = clip.type === 'cut' ? fileSystem.move : fileSystem.copy
        await operation(source, destination, {
          overwrite, signal, onProgress: (count) => {
            size = count
            progress(bytes + count)
          }
        })
      }, signal)
      if (result === 'cancel') break
      if (result === 'done') {
        bytes += size
        if (clip.type === 'cut') {
          const remaining = clipboard.value?.historyId === clip.historyId
            ? clipboard.value.sources.filter(item => !sameFileRef(item, source))
            : clip.sources.filter(item => !sameFileRef(item, source))
          // 元を削除できた項目だけを現在のカット状態と履歴から除く。
          clipboardStore.consumeCutFile(clip.historyId, source.path)
          if (clipboard.value?.historyId === clip.historyId) {
            clipboard.value = remaining.length ? { ...clip, sources: remaining } : null
          }
        }
      }
    }
  })
}

function handleExternalPasteFiles(event: Event): void {
  const detail = (event as CustomEvent<{ entry?: ClipboardEntry, target?: HTMLElement }>).detail
  if (detail.target && !containerRef.value?.contains(detail.target)) return
  if (!detail.target && desktopStore.focusedWindowId !== props.windowId) return
  const entry = detail.entry
  const mountId = entry?.metadata?.mountId
  if (entry?.type !== 'files' || !mountId || !entry.metadata?.paths?.length) return
  void handlePaste({
    type: entry.metadata.isCut ? 'cut' : 'copy',
    sources: entry.metadata.paths.map(path => ({ mountId, path })),
    historyId: entry.id
  })
}

function validateEntryName(value: string): string | undefined {
  return isValidFsEntryName(value) ? undefined : t('core.desktop.dialog.invalidName')
}

async function createEntry(kind: 'file' | 'directory'): Promise<void> {
  const base = current.value
  if (!base || !activeMount.value?.available) return
  const name = await dialog.prompt({
    title: t(kind === 'file' ? 'apps.fileManager.newFile' : 'apps.fileManager.newFolder'),
    inputLabel: t('core.desktop.dialog.name'),
    confirmLabel: t('core.desktop.dialog.create'),
    validate: validateEntryName
  })
  if (name === null) return
  try {
    const target = { ...base, path: joinFsPath(base.path, name.trim()) }
    if (kind === 'file') await fileSystem.writeTextFile(target, '')
    else await fileSystem.mkdir(target, false, true)
  } catch (error) {
    localError.value = toErrorMessage(error)
  }
}

async function renameEntry(entry: FileSystemEntry): Promise<void> {
  const nextName = (await dialog.prompt({
    title: t('apps.fileManager.rename'),
    inputLabel: t('core.desktop.dialog.name'),
    initialValue: entry.name,
    validate: validateEntryName
  }))?.trim()
  if (!nextName || nextName === entry.name) return
  try {
    await fileSystem.rename(entry, nextName)
  } catch (error) {
    localError.value = toErrorMessage(error)
  }
}

async function deleteEntry(entry: FileSystemEntry): Promise<void> {
  if (!await dialog.confirm({
    title: t('apps.fileManager.delete'),
    description: t('apps.fileManager.deleteConfirm', { name: entry.name }),
    confirmLabel: t('apps.fileManager.delete'),
    destructive: true
  })) return
  try {
    await fileSystem.deleteEntry(entry, entry.kind === 'directory')
  } catch (error) {
    localError.value = toErrorMessage(error)
  }
}

async function importItems(base: FileRef, getItems: () => Promise<ImportItem[]>): Promise<void> {
  await runTransfer(async (signal, progress) => {
    const items = await getItems()
    let bytes = 0

    async function write(item: ImportItem, target: FileRef, overwrite: boolean): Promise<void> {
      signal.throwIfAborted()
      if (item.kind === 'directory') {
        await fileSystem.mkdir(target, false, !overwrite)
        for (const child of item.children) await write(child, { ...target, path: joinFsPath(target.path, child.name) }, overwrite)
      } else {
        await fileSystem.writeFile(target, item.file, { overwrite, signal, onProgress: count => progress(bytes + count) })
        bytes += item.file.size
      }
    }

    for (const item of items) {
      const target = { ...base, path: joinFsPath(base.path, item.name) }
      const result = await withConflict(target, (destination, overwrite) => write(item, destination, overwrite), signal)
      if (result === 'cancel') break
    }
  })
}

function pickFiles(folder = false): void {
  const base = current.value
  if (!base || !activeMount.value?.available || transferring.value) return
  if (folder && (!folderInput.value || !('webkitdirectory' in folderInput.value))) {
    type Picker = (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>
    const picker = (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker
    if (!picker) {
      localError.value = t('apps.fileManager.folderImportUnsupported')
      return
    }
    const picking = picker.call(window, { mode: 'read' })
    void importItems(base, async () => [await importHandle(await picking)])
    return
  }
  importTarget.value = { ...base }
  const input = folder ? folderInput.value : fileInput.value
  if (input) {
    input.value = ''
    input.click()
  }
}

function importPicked(event: Event): void {
  const base = importTarget.value
  const files = (event.target as HTMLInputElement).files
  importTarget.value = undefined
  if (base && files?.length) void importItems(base, async () => importFileList(files))
}

function onDrop(event: DragEvent): void {
  const data = event.dataTransfer
  const base = current.value
  if (!data || !base || !activeMount.value?.available || transferring.value) return
  const pending = importDrop(data)
  void importItems(base, () => pending)
}

async function exportSelection(entry?: FileSystemEntry): Promise<void> {
  const items = selection(entry)
  if (!items.length) return
  await runTransfer(async (signal, onProgress) => {
    const first = items[0]!
    if (items.length === 1 && first.kind === 'file') {
      const file = await fileSystem.readFileBlob(first)
      signal.throwIfAborted()
      void downloadFile(file, first.name)
    } else {
      await exportZip(fileSystem, items, { signal, onProgress })
    }
  })
}

const transferMenu = computed(() => [
  { label: t('apps.fileManager.importFiles'), icon: 'i-lucide-upload', onSelect: () => pickFiles() },
  { label: t('apps.fileManager.importFolder'), icon: 'i-lucide-folder-up', onSelect: () => pickFiles(true) },
  { label: t('apps.fileManager.exportSelection'), icon: 'i-lucide-download', disabled: !selection().length, onSelect: () => void exportSelection() },
  { label: t('apps.fileManager.paste'), icon: 'i-lucide-clipboard-paste', disabled: !clipboard.value, onSelect: () => void handlePaste() }
])

// Modals trigger
function showAppChooserModal(entry: FileSystemEntry) {
  targetFileForChooser.value = entry
  appChooserOpen.value = true
}

function selectAppForChooser(appId: string) {
  if (targetFileForChooser.value) {
    void openFile(targetFileForChooser.value, appId)
  }
  appChooserOpen.value = false
  targetFileForChooser.value = null
}

function showProperties(entry: FileSystemEntry) {
  propertiesEntry.value = entry
  propertiesOpen.value = true
}

// Helpers
function getFileIcon(entry: FileSystemEntry): string {
  if (entry.kind === 'directory') return 'i-lucide-folder'
  const ext = '.' + entry.path.split('.').pop()?.toLowerCase()
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'].includes(ext)) {
    return 'i-lucide-file-image'
  }
  if (['.mp4', '.webm', '.ogg', '.mov', '.avi'].includes(ext)) {
    return 'i-lucide-file-video'
  }
  if (['.mp3', '.wav', '.m4a', '.flac'].includes(ext)) {
    return 'i-lucide-file-audio'
  }
  if (['.txt', '.md', '.json', '.js', '.ts', '.html', '.css', '.scss'].includes(ext)) {
    return 'i-lucide-file-code'
  }
  return 'i-lucide-file-text'
}

function getFileTypeName(path: string): string {
  const ext = '.' + path.split('.').pop()?.toLowerCase()
  switch (ext) {
    case '.md': return 'Markdown'
    case '.txt': return 'Text Document'
    case '.json': return 'JSON Document'
    case '.js': return 'JavaScript'
    case '.ts': return 'TypeScript'
    case '.html': return 'HTML Document'
    case '.css': return 'CSS Style Sheet'
    case '.png': return 'PNG Image'
    case '.jpg':
    case '.jpeg': return 'JPEG Image'
    case '.gif': return 'GIF Image'
    case '.webp': return 'WebP Image'
    case '.mp4': return 'MP4 Video'
    case '.mp3': return 'MP3 Audio'
    default: return ext.toUpperCase().slice(1) + ' File'
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.avif', '.tif', '.tiff'])

function isImageFile(path: string): boolean {
  const ext = '.' + path.split('.').pop()?.toLowerCase()
  return IMAGE_EXTENSIONS.has(ext)
}

async function setEntryAsWallpaper(entry: FileSystemEntry): Promise<void> {
  try {
    const blob = await fileSystem.readFileBlob(entry)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        desktopStore.setWallpaper(reader.result)
        notify(t('apps.fileManager.setAsWallpaper') + ': ' + entry.name, { type: 'success' })
      }
    }
    reader.readAsDataURL(blob)
  } catch (err) {
    notify(err instanceof Error ? err.message : t('apps.fileManager.errorGeneric'), { type: 'error' })
  }
}

// Menus and context items mapping
const contextMenuItems = computed(() => (entry: FileSystemEntry) => {
  const isDir = entry.kind === 'directory'
  const isPinned = isFavorite(entry)
  const isImage = !isDir && isImageFile(entry.path)
  const menu: { label: string, icon: string, onSelect: () => void, color?: 'error' }[][] = [
    [
      {
        label: t('apps.fileManager.open'),
        icon: isDir ? 'i-lucide-folder-open' : 'i-lucide-external-link',
        onSelect: () => handleDoubleClick(entry)
      },
      {
        label: t('apps.fileManager.openInNewTab'),
        icon: 'i-lucide-plus',
        onSelect: () => isDir ? createTab(entry) : void openFile(entry)
      }
    ],
    [
      {
        label: t('apps.fileManager.cut'),
        icon: 'i-lucide-scissors',
        onSelect: () => copySelection(entry, 'cut')
      },
      {
        label: t('apps.fileManager.copy'),
        icon: 'i-lucide-copy',
        onSelect: () => copySelection(entry, 'copy')
      }
    ],
    ...(isImage
      ? [[
          {
            label: t('apps.fileManager.setAsWallpaper'),
            icon: 'i-lucide-image',
            onSelect: () => void setEntryAsWallpaper(entry)
          }
        ]]
      : []),
    [
      {
        label: isPinned ? t('apps.fileManager.unpinFromFavorites') : t('apps.fileManager.pinToFavorites'),
        icon: 'i-lucide-pin',
        onSelect: () => toggleFavorite(entry)
      }
    ],
    [
      {
        label: t('apps.fileManager.rename'),
        icon: 'i-lucide-pencil',
        onSelect: () => renameEntry(entry)
      },
      {
        label: t('apps.fileManager.delete'),
        icon: 'i-lucide-trash-2',
        color: 'error' as const,
        onSelect: () => deleteEntry(entry)
      }
    ],
    [
      {
        label: t('apps.fileManager.exportSelection'),
        icon: 'i-lucide-download',
        onSelect: () => void exportSelection(entry)
      },
      {
        label: t('apps.fileManager.properties'),
        icon: 'i-lucide-info',
        onSelect: () => showProperties(entry)
      }
    ]
  ]

  if (!isDir && menu[0]) {
    // Add Open With options
    menu[0].push({
      label: t('apps.fileManager.openWith'),
      icon: 'i-lucide-settings-2',
      onSelect: () => showAppChooserModal(entry)
    })
  }
  if (isDir && menu[0]) {
    menu[0].push({
      label: t('apps.gitViewer.openInGitViewer'),
      icon: 'i-lucide-git-branch',
      onSelect: () => openApp('git-viewer', { args: { path: entry.path, mountId: entry.mountId } })
    })
  }
  return menu
})

const searchDropdownItems = computed(() => {
  const tab = activeTab.value
  if (!tab) return []
  return [
    [
      {
        label: t('apps.fileManager.recursiveSearch'),
        icon: tab.recursiveSearch ? 'i-lucide-check-square' : 'i-lucide-square',
        onSelect: () => {
          tab.recursiveSearch = !tab.recursiveSearch
        }
      }
    ]
  ]
})

const backgroundContextMenuItems = computed(() => [
  [
    {
      label: t('apps.fileManager.newFolder'),
      icon: 'i-lucide-folder-plus',
      onSelect: () => createEntry('directory')
    },
    {
      label: t('apps.fileManager.newFile'),
      icon: 'i-lucide-file-plus',
      onSelect: () => createEntry('file')
    }
  ],
  [
    {
      label: t('apps.fileManager.paste'),
      icon: 'i-lucide-clipboard-paste',
      disabled: !clipboard.value,
      onSelect: () => handlePaste()
    }
  ],
  [
    {
      label: t('apps.fileManager.refresh'),
      icon: 'i-lucide-refresh-cw',
      onSelect: () => loadEntries()
    }
  ]
])

// Tab context menu
const tabContextMenuItems = computed(() => (tab: FileManagerTab) => [
  [
    {
      label: t('apps.fileManager.duplicateTab'),
      icon: 'i-lucide-copy',
      onSelect: () => duplicateTab(tab)
    },
    {
      label: t('apps.fileManager.closeTab'),
      icon: 'i-lucide-x',
      disabled: tabs.value.length <= 1,
      onSelect: () => closeTab(tab.id)
    }
  ]
])

function affectsDirectory(change: FileRef, directory: FileRef): boolean {
  return change.mountId === directory.mountId
    && (dirnameFsPath(change.path) === directory.path || change.path === directory.path
      || directory.path.startsWith(change.path + '/'))
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined
let needsViewRefresh = false
const changedTrees = new Map<string, FileRef>()
function refreshOnChange(change: FileSystemChange): void {
  if ('mountId' in change) {
    if (current.value?.mountId === change.mountId) needsViewRefresh = true
    for (const key of expanded) {
      const [mountId, path] = JSON.parse(key) as [string, string]
      if (mountId === change.mountId) changedTrees.set(key, { mountId, path })
    }
  } else {
    const refs = 'source' in change ? [change.source, change.target] : [change.target]
    const target = current.value
    if (target && refs.some(ref => affectsDirectory(ref, target)
      || (activeTab.value?.recursiveSearch && ref.mountId === target.mountId
        && ref.path.startsWith(target.path === '/' ? '/' : target.path + '/')))) {
      needsViewRefresh = true
    }
    for (const key of expanded) {
      const [mountId, path] = JSON.parse(key) as [string, string]
      const target = { mountId, path }
      if (refs.some(ref => affectsDirectory(ref, target))) changedTrees.set(key, target)
    }
  }
  if (refreshTimer || (!needsViewRefresh && !changedTrees.size)) return
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined
    if (needsViewRefresh) {
      needsViewRefresh = false
      void loadEntries(false)
      void performSearch()
    }
    for (const target of changedTrees.values()) void loadTree(target)
    changedTrees.clear()
  }, 40)
}

const unsubscribe = fileSystem.subscribe(refreshOnChange)
let resizeObserver: ResizeObserver | undefined
watch([activeTabId, current, () => activeMount.value?.available], () => {
  void loadEntries()
}, { flush: 'sync' })
watch([activeTabId, current, () => activeTab.value?.searchQuery, () => activeTab.value?.recursiveSearch], () => {
  void performSearch()
})
watch(isCompact, (compact) => {
  showSidebar.value = !compact
})

onMounted(async () => {
  if (containerRef.value) {
    containerWidth.value = containerRef.value.clientWidth
    resizeObserver = new ResizeObserver(([entry]) => {
      if (entry) containerWidth.value = entry.contentRect.width
    })
    resizeObserver.observe(containerRef.value)
  }
  window.addEventListener('txun:clipboard-paste-files', handleExternalPasteFiles)
  favoriteStore.load()
  const args = desktopStore.windows.find(window => window.id === props.windowId)?.args
  const mountId = typeof args?.mountId === 'string' ? args.mountId : fileSystem.defaultMountId
  const path = typeof args?.path === 'string' ? fileSystem.resolvePath('/', args.path) : '/'
  createTab({ mountId, path })
  await fileSystem.restoreMounts()
})

onScopeDispose(() => {
  unsubscribe()
  resizeObserver?.disconnect()
  clearTimeout(refreshTimer)
  transferController?.abort()
  finishConflict('cancel')
  window.removeEventListener('txun:clipboard-paste-files', handleExternalPasteFiles)
})
</script>

<template>
  <div
    ref="containerRef"
    class="file-manager"
  >
    <!-- Tabs Header -->
    <div class="tab-header">
      <div class="tabs-list">
        <UContextMenu
          v-for="tab in tabs"
          :key="tab.id"
          :items="tabContextMenuItems(tab)"
        >
          <div
            class="tab-item"
            :class="{ active: tab.id === activeTabId }"
            @click="activeTabId = tab.id"
          >
            <UIcon
              name="i-lucide-folder"
              class="tab-folder-icon"
            />
            <span class="tab-label">{{ basenameFsPath(tab.current.path) || mountLabel(tab.current.mountId) }}</span>
            <UButton
              v-if="tabs.length > 1"
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-x"
              class="tab-close-btn"
              :aria-label="t('apps.fileManager.closeTab')"
              @click.stop="closeTab(tab.id)"
            />
          </div>
        </UContextMenu>
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-plus"
          class="tab-add-btn"
          :aria-label="t('apps.fileManager.newTab')"
          @click="createTab()"
        />
      </div>
    </div>

    <!-- Navigation / Toolbar -->
    <div class="toolbar">
      <div class="navigation-buttons">
        <UButton
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-arrow-left"
          :disabled="!activeTab || activeTab.backStack.length === 0"
          @click="goBack"
        />
        <UButton
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-arrow-right"
          :disabled="!activeTab || activeTab.forwardStack.length === 0"
          @click="goForward"
        />
        <UButton
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-arrow-up"
          :disabled="!activeTab || activeTab.current.path === '/'"
          @click="goUp"
        />
        <UButton
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :loading="isLoading"
          @click="loadEntries()"
        />
      </div>

      <!-- Path input/breadcrumbs container -->
      <div class="breadcrumb-container">
        <UBreadcrumb
          :items="breadcrumbLinks"
          class="breadcrumb"
        />
      </div>

      <!-- Search & Layout Toggle -->
      <div
        v-if="activeTab"
        class="toolbar-actions"
      >
        <div class="search-box">
          <UInput
            v-model="activeTab.searchQuery"
            icon="i-lucide-search"
            :placeholder="t('apps.fileManager.searchPlaceholder')"
            class="search-input"
          />
          <UDropdownMenu :items="searchDropdownItems">
            <UButton
              size="sm"
              variant="ghost"
              color="neutral"
              icon="i-lucide-sliders-horizontal"
            />
          </UDropdownMenu>
        </div>

        <UDropdownMenu :items="transferMenu">
          <UButton
            size="sm"
            variant="ghost"
            color="neutral"
            icon="i-lucide-arrow-down-up"
            :aria-label="t('apps.fileManager.transferMenu')"
            :disabled="!activeMount?.available || transferring"
          />
        </UDropdownMenu>

        <div class="layout-toggle">
          <UButton
            size="sm"
            :variant="currentLayout === 'grid' ? 'solid' : 'ghost'"
            color="neutral"
            icon="i-lucide-grid"
            @click="currentLayout = 'grid'"
          />
          <UButton
            size="sm"
            :variant="currentLayout === 'list' ? 'solid' : 'ghost'"
            color="neutral"
            icon="i-lucide-list"
            @click="currentLayout = 'list'"
          />
        </div>
      </div>
    </div>

    <!-- Main Workspace -->
    <input
      ref="fileInput"
      type="file"
      multiple
      hidden
      @change="importPicked"
    >
    <input
      ref="folderInput"
      type="file"
      webkitdirectory
      multiple
      hidden
      @change="importPicked"
    >
    <USplitter
      class="workspace-area"
      :items="splitPanels"
      :orientation="isCompact ? 'vertical' : 'horizontal'"
      :ui="{ panel: 'min-w-0 min-h-0' }"
    >
      <template #sidebar>
        <aside class="sidebar">
          <div class="sidebar-section">
            <p class="section-title">
              {{ t('apps.fileManager.favorites') }}
            </p>
            <div class="section-items">
              <button
                v-for="favorite in favorites"
                :key="keyFor(favorite)"
                class="sidebar-item"
                :class="{ active: current && sameFileRef(current, favorite) }"
                :title="`${mountLabel(favorite.mountId)}:${favorite.path}`"
                @click="selectTreeLocation(favorite)"
              >
                <UIcon
                  name="i-lucide-folder-heart"
                  class="item-icon"
                />
                <span>{{ basenameFsPath(favorite.path) || mountLabel(favorite.mountId) }}</span>
              </button>
              <button
                v-for="path in legacy"
                :key="path"
                class="sidebar-item"
                :title="t('apps.fileManager.legacyFavorite')"
                @click="assignFavorite(path)"
              >
                <UIcon
                  name="i-lucide-link"
                  class="item-icon"
                />
                <span>{{ path }}</span>
              </button>
            </div>
          </div>

          <div
            v-for="kind in driveKinds"
            :key="kind"
            class="sidebar-section"
          >
            <div class="flex items-center justify-between">
              <p class="section-title">
                {{ t(`core.desktop.filesystem.${kind}`) }}
              </p>
              <UButton
                size="xs"
                variant="ghost"
                color="neutral"
                icon="i-lucide-plus"
                :aria-label="t(kind === 'internal' ? 'core.desktop.filesystem.create' : 'core.desktop.filesystem.addExternal')"
                :disabled="kind === 'internal' ? !fileSystem.isOpfsSupported.value : !fileSystem.isExternalSupported.value"
                @click="kind === 'internal' ? driveManager.create() : driveManager.addExternal()"
              />
            </div>
            <p
              v-if="fileSystem.isRestored.value && (kind === 'external' ? !fileSystem.isExternalSupported.value : !fileSystem.isOpfsSupported.value)"
              class="px-2 text-xs text-muted"
            >
              {{ t(kind === 'external' ? 'core.desktop.filesystem.externalUnsupported' : 'core.desktop.filesystem.opfsUnsupported') }}
            </p>
            <div
              v-for="mount in fileSystem.mounts.value.filter(item => item.kind === kind)"
              :key="mount.id"
              class="section-items"
            >
              <UContextMenu :items="driveManager.items(mount)">
                <div class="flex min-w-0 items-center gap-0.5">
                  <UButton
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    :disabled="!mount.available"
                    :icon="expanded.has(keyFor({ mountId: mount.id, path: '/' })) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                    :aria-label="t('apps.fileManager.toggleTree', { name: mount.name })"
                    :aria-expanded="expanded.has(keyFor({ mountId: mount.id, path: '/' }))"
                    @click="toggleTree({ mountId: mount.id, path: '/' })"
                  />
                  <button
                    class="sidebar-item min-w-0 flex-1"
                    :class="{ active: current?.mountId === mount.id && current.path === '/' }"
                    :title="mount.name"
                    @click="selectTreeLocation({ mountId: mount.id, path: '/' })"
                  >
                    <UIcon
                      name="i-lucide-hard-drive"
                      class="item-icon shrink-0"
                    />
                    <span>{{ mount.name }}</span>
                  </button>
                  <UDropdownMenu :items="driveManager.items(mount)">
                    <UButton
                      size="xs"
                      variant="ghost"
                      color="neutral"
                      icon="i-lucide-ellipsis"
                      :aria-label="t('core.desktop.filesystem.options')"
                    />
                  </UDropdownMenu>
                </div>
              </UContextMenu>
              <p
                v-if="expanded.has(keyFor({ mountId: mount.id, path: '/' })) && treeErrors.get(keyFor({ mountId: mount.id, path: '/' }))"
                class="ps-4 text-xs text-error"
              >
                {{ treeErrors.get(keyFor({ mountId: mount.id, path: '/' })) }}
              </p>
              <template
                v-for="{ entry, depth } in treeRows(mount.id)"
                :key="keyFor(entry)"
              >
                <div
                  class="flex min-w-0 items-center gap-0.5"
                  :style="{ paddingInlineStart: `${Math.min(depth, 8) * 0.75}rem` }"
                >
                  <UButton
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    :icon="expanded.has(keyFor(entry)) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                    :aria-label="t('apps.fileManager.toggleTree', { name: entry.name })"
                    :aria-expanded="expanded.has(keyFor(entry))"
                    @click="toggleTree(entry)"
                  />
                  <button
                    class="sidebar-item min-w-0"
                    :class="{ active: current && sameFileRef(current, entry) }"
                    :title="entry.name"
                    @click="selectTreeLocation(entry)"
                  >
                    <UIcon
                      name="i-lucide-folder"
                      class="item-icon shrink-0"
                    />
                    <span>{{ entry.name }}</span>
                  </button>
                </div>
                <p
                  v-if="expanded.has(keyFor(entry)) && treeErrors.get(keyFor(entry))"
                  class="ps-5 text-xs text-error"
                >
                  {{ treeErrors.get(keyFor(entry)) }}
                </p>
              </template>
            </div>
          </div>
        </aside>
      </template>

      <template #listing>
        <!-- Main Directory View -->
        <UContextMenu
          :items="backgroundContextMenuItems"
          class="content-wrapper"
        >
          <div
            class="main-content"
            @dragover.prevent
            @drop.prevent="onDrop"
          >
            <!-- State alerts -->
            <UAlert
              v-if="fileSystem.isRestored.value && !activeMount?.available"
              icon="i-lucide-info"
              color="neutral"
              variant="soft"
              :description="fileSystem.internalError.value && current?.mountId === fileSystem.defaultMountId
                ? t(`core.desktop.filesystem.errors.${fileSystem.internalError.value}`)
                : t('core.desktop.filesystem.unavailable')"
              class="state-alert"
            />

            <UAlert
              v-if="localError"
              icon="i-lucide-triangle-alert"
              color="error"
              variant="soft"
              :description="localError"
              class="state-alert"
            />

            <!-- Loading state -->
            <div
              v-if="isLoading || isSearching"
              class="loading-overlay"
            >
              <UIcon
                name="i-lucide-refresh-cw"
                class="spin-icon"
              />
              <span>{{ t('apps.fileManager.loading') }}</span>
            </div>

            <!-- Empty Directory -->
            <div
              v-else-if="activeMount?.available && displayedEntries.length === 0"
              class="empty-state"
            >
              <UIcon
                name="i-lucide-folder-open"
                class="empty-icon"
              />
              <p>{{ t('apps.fileManager.empty') }}</p>
            </div>

            <!-- Grid layout -->
            <div
              v-else-if="activeMount?.available && currentLayout === 'grid'"
              class="grid-view"
            >
              <UContextMenu
                v-for="entry in displayedEntries"
                :key="keyFor(entry)"
                :items="contextMenuItems(entry)"
              >
                <button
                  class="grid-item"
                  :class="{ selected: activeTab?.selectedPaths.includes(entry.path) }"
                  @click="selectEntry(entry, $event)"
                  @dblclick="handleDoubleClick(entry)"
                >
                  <div class="icon-container">
                    <UIcon
                      :name="getFileIcon(entry)"
                      :class="['file-icon', entry.kind === 'directory' ? 'icon-dir' : 'icon-file']"
                    />
                    <UIcon
                      v-if="isFavorite(entry)"
                      name="i-lucide-star"
                      class="fav-badge"
                    />
                  </div>
                  <span
                    class="file-name"
                    :title="entry.name"
                  >{{ entry.name }}</span>
                </button>
              </UContextMenu>
            </div>

            <!-- List layout -->
            <div
              v-else-if="activeMount?.available && currentLayout === 'list'"
              class="list-view"
            >
              <table class="file-table">
                <thead>
                  <tr>
                    <th>{{ t('apps.fileManager.headerName') }}</th>
                    <th>{{ t('apps.fileManager.headerSize') }}</th>
                    <th>{{ t('apps.fileManager.headerType') }}</th>
                    <th>{{ t('apps.fileManager.headerModified') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="entry in displayedEntries"
                    :key="keyFor(entry)"
                    :class="{ selected: activeTab?.selectedPaths.includes(entry.path) }"
                    @click="selectEntry(entry, $event)"
                    @dblclick="handleDoubleClick(entry)"
                  >
                    <td class="col-name">
                      <UContextMenu :items="contextMenuItems(entry)">
                        <div class="name-cell">
                          <UIcon
                            :name="getFileIcon(entry)"
                            :class="['file-icon-mini', entry.kind === 'directory' ? 'icon-dir' : 'icon-file']"
                          />
                          <span
                            class="item-name"
                            :title="entry.name"
                          >{{ entry.name }}</span>
                          <UIcon
                            v-if="isFavorite(entry)"
                            name="i-lucide-star"
                            class="fav-mini-badge"
                          />
                        </div>
                      </UContextMenu>
                    </td>
                    <td>{{ entry.kind === 'directory' ? '-' : formatFileSize(entry.size ?? 0) }}</td>
                    <td>{{ entry.kind === 'directory' ? t('apps.fileManager.propKindDir') : getFileTypeName(entry.path) }}</td>
                    <td>{{ entry.lastModified ? new Date(entry.lastModified).toLocaleString() : '-' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </UContextMenu>
      </template>
    </USplitter>

    <!-- Status Bar -->
    <div
      v-if="activeTab"
      class="status-bar"
    >
      <div class="status-left">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-panel-left"
          :aria-label="t('apps.fileManager.sidebar')"
          :aria-expanded="showSidebar"
          @click="showSidebar = !showSidebar"
        />
        <span>{{ activeTab.current.path }}</span>
      </div>
      <div class="status-right">
        <span>{{ displayedEntries.length }} {{ t('apps.fileManager.items') }}</span>
        <span
          v-if="clipboard"
          class="clipboard-indicator"
        >
          <UIcon
            name="i-lucide-clipboard"
            class="clipboard-icon"
          />
          {{ t(`apps.fileManager.${clipboard.type}`) }} ({{ clipboard.sources.length }})
        </span>
      </div>
    </div>

    <div
      v-if="transferring"
      class="flex items-center gap-2 border-t border-default px-3 py-1 text-sm"
      role="status"
    >
      <UIcon
        name="i-lucide-loader-circle"
        class="animate-spin"
      />
      <span class="flex-1">{{ t('apps.fileManager.transferProgress', { size: formatFileSize(processedBytes) }) }}</span>
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        :label="t('apps.fileManager.cancel')"
        @click="transferController?.abort(); finishConflict('cancel')"
      />
    </div>

    <UModal
      :open="!!conflict"
      :title="t('apps.fileManager.conflictTitle')"
      :description="conflict ? t('apps.fileManager.conflictDescription', { path: mountLabel(conflict.target.mountId) + ':' + conflict.target.path }) : ''"
      @update:open="value => { if (!value) finishConflict('cancel') }"
    >
      <template #body>
        <UFormField :label="t('apps.fileManager.saveAs')">
          <UInput
            v-model="conflictName"
            class="w-full"
          />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="conflict?.canOverwrite"
            :label="t('apps.fileManager.overwrite')"
            color="warning"
            @click="finishConflict('overwrite')"
          />
          <UButton
            :label="t('apps.fileManager.skip')"
            color="neutral"
            variant="soft"
            @click="finishConflict('skip')"
          />
          <UButton
            :label="t('apps.fileManager.saveAs')"
            color="neutral"
            variant="soft"
            :disabled="!isValidFsEntryName(conflictName) || (conflict && conflictName === basenameFsPath(conflict.target.path))"
            @click="finishConflict('rename')"
          />
          <UButton
            :label="t('apps.fileManager.cancel')"
            color="neutral"
            variant="ghost"
            @click="finishConflict('cancel')"
          />
        </div>
      </template>
    </UModal>

    <!-- Properties Modal -->
    <UModal
      v-model:open="propertiesOpen"
      :ui="{ content: 'max-w-md' }"
    >
      <template #content>
        <div
          v-if="propertiesEntry"
          class="modal-container"
        >
          <div class="modal-header">
            <h3 class="modal-title">
              <UIcon
                :name="getFileIcon(propertiesEntry)"
                class="modal-title-icon"
              />
              {{ t('apps.fileManager.propertiesTitle', { name: propertiesEntry.name }) }}
            </h3>
          </div>
          <div class="modal-body properties-details">
            <div class="prop-row">
              <span class="prop-label">{{ t('apps.fileManager.headerName') }}:</span>
              <span class="prop-value">{{ propertiesEntry.name }}</span>
            </div>
            <div class="prop-row">
              <span class="prop-label">{{ t('apps.fileManager.propPath') }}:</span>
              <span class="prop-value path-value">{{ propertiesEntry.path }}</span>
            </div>
            <div class="prop-row">
              <span class="prop-label">{{ t('apps.fileManager.propKind') }}:</span>
              <span class="prop-value">
                {{ propertiesEntry.kind === 'directory' ? t('apps.fileManager.propKindDir') : getFileTypeName(propertiesEntry.path) }}
              </span>
            </div>
            <div
              v-if="propertiesEntry.kind !== 'directory'"
              class="prop-row"
            >
              <span class="prop-label">{{ t('apps.fileManager.propSize') }}:</span>
              <span class="prop-value">{{ formatFileSize(propertiesEntry.size ?? 0) }} ({{ propertiesEntry.size }} bytes)</span>
            </div>
            <div
              v-if="propertiesEntry.lastModified"
              class="prop-row"
            >
              <span class="prop-label">{{ t('apps.fileManager.propLastModified') }}:</span>
              <span class="prop-value">{{ new Date(propertiesEntry.lastModified).toLocaleString() }}</span>
            </div>
          </div>
          <div class="modal-footer">
            <UButton
              color="neutral"
              variant="solid"
              @click="propertiesOpen = false"
            >
              {{ t('apps.fileManager.ok') }}
            </UButton>
          </div>
        </div>
      </template>
    </UModal>

    <!-- App Chooser Modal -->
    <UModal
      v-model:open="appChooserOpen"
      :ui="{ content: 'max-w-md' }"
    >
      <template #content>
        <div class="modal-container">
          <div class="modal-header">
            <h3 class="modal-title">
              <UIcon
                name="i-lucide-settings"
                class="modal-title-icon"
              />
              {{ t('apps.fileManager.selectApp') }}
            </h3>
          </div>
          <div class="modal-body app-list">
            <p class="modal-desc">
              {{ t('apps.fileManager.selectAppDesc') }}
            </p>
            <button
              v-for="app in desktopStore.apps"
              :key="app.id"
              class="app-chooser-item"
              @click="selectAppForChooser(app.id)"
            >
              <UIcon
                :name="app.icon"
                class="app-icon"
              />
              <span>{{ t(app.nameKey) }}</span>
            </button>
          </div>
          <div class="modal-footer">
            <UButton
              color="neutral"
              variant="ghost"
              @click="appChooserOpen = false"
            >
              {{ t('apps.fileManager.cancel') }}
            </UButton>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<style lang="scss" scoped>
.file-manager {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--ui-bg);
  color: var(--ui-text);
  overflow: hidden;
  font-family: var(--font-sans, Inter, sans-serif);
}

// Tab Header Styling (Explorer Style)
.tab-header {
  display: flex;
  align-items: center;
  background: var(--ui-bg-elevated);
  border-bottom: 1px solid var(--ui-border);
  padding: 0.25rem 0.5rem 0;
  flex-shrink: 0;

  .tabs-list {
    display: flex;
    align-items: center;
    gap: 0.125rem;
    overflow-x: auto;
    scrollbar-width: none;
    &::-webkit-scrollbar {
      display: none;
    }

    .tab-item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.375rem 0.75rem;
      border-radius: 0.375rem 0.375rem 0 0;
      background: transparent;
      color: var(--ui-text-muted);
      cursor: pointer;
      font-size: 0.75rem;
      border: 1px solid transparent;
      border-bottom: none;
      transition: all 0.15s ease;
      min-width: 6rem;
      max-width: 12rem;
      position: relative;

      &:hover {
        background: rgba(255, 255, 255, 0.05);
        color: var(--ui-text);
      }

      &.active {
        background: var(--ui-bg);
        color: var(--ui-text);
        border-color: var(--ui-border);
        border-bottom: 1px solid var(--ui-bg);
        z-index: 2;

        &::after {
          content: '';
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          height: 2px;
          background: var(--ui-primary);
        }
      }

      .tab-folder-icon {
        color: var(--ui-primary);
        font-size: 0.875rem;
      }

      .tab-label {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .tab-close-btn {
        padding: 0;
        margin-left: 0.25rem;
        opacity: 0.5;
        &:hover {
          opacity: 1;
          color: var(--ui-error);
        }
      }
    }
  }

  .tab-add-btn {
    border-radius: 0.25rem;
    padding: 0.25rem;
  }
}

// Toolbar
.toolbar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem;
  background: var(--ui-bg);
  border-bottom: 1px solid var(--ui-border);
  flex-shrink: 0;
  flex-wrap: wrap;

  .navigation-buttons {
    display: flex;
    align-items: center;
    gap: 0.125rem;
  }

  .breadcrumb-container {
    flex: 1;
    min-width: 10rem;
    background: var(--ui-bg-elevated);
    border: 1px solid var(--ui-border);
    border-radius: 0.375rem;
    padding: 0.25rem 0.5rem;
    display: flex;
    align-items: center;
    overflow-x: auto;
    font-size: 0.75rem;
  }

  .toolbar-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;

    .search-box {
      display: flex;
      align-items: center;
      gap: 0.75rem;

      .search-input {
        width: 10rem;
      }
    }

    .layout-toggle {
      display: flex;
      border: 1px solid var(--ui-border);
      border-radius: 0.375rem;
      overflow: hidden;
    }
  }
}

// Workspace Area
.workspace-area {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

// Sidebar (macOS Finder / Windows 11 Explorer Sidebar)
.sidebar {
  width: 100%;
  height: 100%;
  background: var(--ui-bg-elevated);
  padding: 0.75rem 0.5rem;
  overflow-y: auto;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;

  .sidebar-section {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;

    .section-title {
      font-size: 0.65rem;
      font-weight: 700;
      color: var(--ui-text-muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin: 0 0.5rem 0.25rem;
      display: flex;
      align-items: center;
      gap: 0.375rem;

      .section-icon {
        font-size: 0.75rem;
      }
    }

    .section-items {
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
    }

    .sidebar-item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.375rem 0.5rem;
      border-radius: 0.375rem;
      background: transparent;
      border: none;
      color: var(--ui-text);
      cursor: pointer;
      text-align: left;
      font-size: 0.75rem;
      transition: background-color 0.1s ease;
      width: 100%;

      &:hover {
        background: rgba(255, 255, 255, 0.05);
      }

      &.active {
        background: color-mix(in srgb, var(--ui-primary) 12%, transparent);
        color: var(--ui-primary);
        font-weight: 600;

        .item-icon {
          color: var(--ui-primary);
        }
      }

      .item-icon {
        color: var(--ui-text-muted);
        font-size: 0.875rem;
      }

      span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .sidebar-empty {
      font-size: 0.7rem;
      color: var(--ui-text-muted);
      padding: 0.5rem;
      text-align: center;
    }
  }

}

// Content Wrapper & Main Content View
.content-wrapper {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
}

.main-content {
  flex: 1;
  overflow-y: auto;
  padding: 1rem;
  position: relative;
  height: 100%;
}

// State alerts
.state-alert {
  margin-bottom: 0.75rem;
}

// Loading Spinner overlay
.loading-overlay {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.2);
  z-index: 10;
  gap: 0.5rem;
  color: var(--ui-text-muted);
  font-size: 0.8125rem;

  .spin-icon {
    font-size: 1.5rem;
    animation: spin 1s linear infinite;
  }
}

@keyframes spin {
  100% { transform: rotate(360deg); }
}

// Empty State
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 70%;
  color: var(--ui-text-muted);
  font-size: 0.875rem;
  gap: 0.5rem;

  .empty-icon {
    font-size: 3rem;
    opacity: 0.3;
    color: var(--ui-primary);
  }
}

// Grid View (Standard Icon Mode)
.grid-view {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
  gap: 0.75rem;

  .grid-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
    padding: 0.5rem 0.25rem;
    border-radius: 0.375rem;
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    text-align: center;
    transition: all 0.1s ease;
    width: 100%;

    &:hover {
      background: rgba(255, 255, 255, 0.05);
      border-color: var(--ui-border);
    }

    &.selected {
      background: color-mix(in srgb, var(--ui-primary) 10%, transparent);
      border-color: var(--ui-primary);
      box-shadow: 0 0 0 1px var(--ui-primary);
    }

    .icon-container {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;

      .file-icon {
        font-size: 2.25rem;
      }

      .icon-dir {
        color: var(--ui-primary);
      }

      .icon-file {
        color: var(--ui-text-muted);
      }

      .fav-badge {
        position: absolute;
        bottom: -2px;
        right: -2px;
        font-size: 0.65rem;
        color: var(--ui-warning);
        background: var(--ui-bg);
        border-radius: 50%;
        padding: 1px;
      }
    }

    .file-name {
      font-size: 0.725rem;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: inherit;
    }
  }
}

// List View (Explorer Detail View)
.list-view {
  border: 1px solid var(--ui-border);
  border-radius: 0.375rem;
  background: var(--ui-bg);
  overflow-y: auto;
  flex: 1;
  min-height: 0;

  .file-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
    text-align: left;

    th, td {
      padding: 0.5rem 0.75rem;
      border-bottom: 1px solid var(--ui-border);
    }

    th {
      background: var(--ui-bg-elevated);
      font-weight: 600;
      color: var(--ui-text-muted);
      user-select: none;
      position: sticky;
      top: 0;
      z-index: 10;
    }

    tr {
      cursor: pointer;
      transition: background-color 0.1s ease;

      &:hover {
        background: rgba(255, 255, 255, 0.03);
      }

      &.selected {
        background: color-mix(in srgb, var(--ui-primary) 10%, transparent);
        td {
          border-bottom-color: var(--ui-primary);
        }
      }
    }

    .col-name {
      max-width: 18rem;
    }

    .name-cell {
      display: flex;
      align-items: center;
      gap: 0.5rem;

      .file-icon-mini {
        font-size: 1.125rem;
      }

      .icon-dir {
        color: var(--ui-primary);
      }

      .icon-file {
        color: var(--ui-text-muted);
      }

      .item-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .fav-mini-badge {
        font-size: 0.7rem;
        color: var(--ui-warning);
        margin-left: 0.25rem;
      }
    }
  }
}

// Status Bar
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.25rem 0.75rem;
  background: var(--ui-bg-elevated);
  border-top: 1px solid var(--ui-border);
  font-size: 0.7rem;
  color: var(--ui-text-muted);
  flex-shrink: 0;

  .status-left, .status-right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .clipboard-indicator {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--ui-primary);
    background: color-mix(in srgb, var(--ui-primary) 10%, transparent);
    padding: 0.0625rem 0.375rem;
    border-radius: 0.25rem;

    .clipboard-icon {
      font-size: 0.75rem;
    }
  }
}

// Modal Containers (Nuxt UI modal wraps)
.modal-container {
  display: flex;
  flex-direction: column;
  background: var(--ui-bg);
  border-radius: 0.5rem;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.3);
  overflow: hidden;
  border: 1px solid var(--ui-border);

  .modal-header {
    padding: 1rem;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-bg-elevated);

    .modal-title {
      font-size: 0.875rem;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 0.5rem;

      .modal-title-icon {
        color: var(--ui-primary);
        font-size: 1.125rem;
      }
    }
  }

  .modal-body {
    padding: 1rem;

    .modal-desc {
      font-size: 0.75rem;
      color: var(--ui-text-muted);
      margin-bottom: 0.75rem;
    }
  }

  .modal-footer {
    padding: 0.75rem 1rem;
    border-top: 1px solid var(--ui-border);
    background: var(--ui-bg-elevated);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  // Properties details specific
  .properties-details {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    font-size: 0.75rem;

    .prop-row {
      display: flex;
      gap: 0.5rem;
      align-items: baseline;

      .prop-label {
        font-weight: 600;
        color: var(--ui-text-muted);
        width: 6rem;
        flex-shrink: 0;
      }

      .prop-value {
        color: var(--ui-text);
        word-break: break-all;
      }

      .path-value {
        font-family: monospace;
      }
    }
  }

  // Application List chooser specific
  .app-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    max-height: 16rem;
    overflow-y: auto;

    .app-chooser-item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.5rem 0.75rem;
      border: 1px solid var(--ui-border);
      border-radius: 0.375rem;
      background: transparent;
      color: var(--ui-text);
      cursor: pointer;
      text-align: left;
      font-size: 0.75rem;
      transition: background-color 0.1s ease;
      width: 100%;

      &:hover {
        background: var(--ui-bg-elevated);
        border-color: var(--ui-primary);
      }

      .app-icon {
        color: var(--ui-primary);
        font-size: 1.125rem;
      }
    }
  }
}
</style>
