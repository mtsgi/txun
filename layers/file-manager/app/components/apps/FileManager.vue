<script setup lang="ts">
import type { FileRef, FileSystemEntry } from '#layers/txunos-core/app/stores/filesystem'
import type { IntentAction, IntentData } from '#layers/txunos-core/app/utils/intent'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useClipboardStore, type ClipboardEntry } from '#layers/txunos-core/app/stores/clipboard'

import { fileRefKey as keyFor, type FileBrowserLocation } from '#layers/txunos-core/app/composables/useFileBrowser'
import { formatFileSize, getFileIcon, getFileTypeName } from '#layers/txunos-core/app/utils/file-browser'
import { sameFileRef } from '#layers/txunos-core/app/composables/useFileFavorites'
import { basenameFsPath, dirnameFsPath, isValidFsEntryName, joinFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { DesktopFileSystemError, mapFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import { downloadFile, exportZip } from '../../utils/file-export'
import { importDrop, importFileList, importHandle } from '../../utils/file-import'
import type { ImportItem } from '../../utils/file-import'

const props = defineProps<{ windowId: string }>()

const { t, te } = useI18n()
const { notify } = useDesktopNotification()
const fileSystem = useFileSystem()
const desktopStore = useDesktopStore()
const dialogs = useWindowDialogStore()
const clipboardStore = useClipboardStore()
const { dispatchIntent, resolveCandidates } = useIntent(props.windowId)
const intentStore = useIntentStore()
const driveManager = useDriveManagement(props.windowId)
const dialog = useWindowDialog(props.windowId)
const toErrorMessage = useFileSystemMessages()
const favoriteStore = useFileFavorites()
const { favorites, legacy } = favoriteStore

// Interfaces
interface FileManagerTab extends FileBrowserLocation {
  id: string
  selectedKeys: string[]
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

const splitPanels = computed(() => showSidebar.value
  ? [
      { id: 'sidebar', slot: 'sidebar' as const, defaultSize: isCompact.value ? 40 : 28, minSize: 16, maxSize: 55 },
      { id: 'listing', slot: 'listing' as const, minSize: 40 }
    ]
  : [{ id: 'listing', slot: 'listing' as const, minSize: 40 }])

// Search states

// Modals
const propertiesOpen = ref(false)
const propertiesEntry = ref<FileSystemEntry | null>(null)

// Computed Active Tab
const activeTab = computed(() => {
  return tabs.value.find(t => t.id === activeTabId.value) || tabs.value[0]
})

const browser = useFileBrowser(() => activeTab.value, () => {
  if (activeTab.value) activeTab.value.selectedKeys = []
  localError.value = null
})
const {
  current, activeMount, displayedEntries, isLoading, isSearching, sort, expanded, treeErrors, error: browseError,
  navigate: navigateTo, back: goBack, forward: goForward, up: goUp, refresh: loadEntries, toggleTree, treeRows
} = browser
const selectedKeys = computed(() => new Set(activeTab.value?.selectedKeys))
const searchQuery = computed({
  get: () => activeTab.value?.searchQuery ?? '',
  set: (value) => { if (activeTab.value) activeTab.value.searchQuery = value }
})
const recursiveSearch = computed({
  get: () => activeTab.value?.recursiveSearch ?? false,
  set: (value) => { if (activeTab.value) activeTab.value.recursiveSearch = value }
})

// Methods
function mountLabel(id: string): string {
  return fileSystem.mounts.value.find(mount => mount.id === id)?.name ?? id
}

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
    selectedKeys: [],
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
    selectedKeys: [...tab.selectedKeys],
    backStack: [...tab.backStack],
    forwardStack: [...tab.forwardStack],
    searchQuery: tab.searchQuery,
    recursiveSearch: tab.recursiveSearch
  }
  tabs.value.push(newTab)
  activeTabId.value = newTab.id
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

function selectEntry(entry: FileSystemEntry, event: MouseEvent | KeyboardEvent): void {
  const tab = activeTab.value
  if (!tab) return
  const key = keyFor(entry)
  if (event.ctrlKey || event.metaKey || event.shiftKey) {
    tab.selectedKeys = tab.selectedKeys.includes(key)
      ? tab.selectedKeys.filter(selected => selected !== key)
      : [...tab.selectedKeys, key]
  } else {
    tab.selectedKeys = [key]
  }
}

function selection(entry?: FileSystemEntry): FileSystemEntry[] {
  const selected = activeTab.value?.selectedKeys ?? []
  if (entry && !selected.includes(keyFor(entry))) return [entry]
  return displayedEntries.value.filter(item => selected.includes(keyFor(item)))
}

function toIntentData(entry: FileSystemEntry): IntentData {
  const ref = { mountId: entry.mountId, path: entry.path }
  return entry.kind === 'directory' ? { kind: 'directory', ref } : { kind: 'file', ref, mime: entry.mime }
}

async function launchEntries(entries: FileSystemEntry[], action: IntentAction = 'open', chooseApp = false, appId?: string): Promise<void> {
  const result = await dispatchIntent({ action, items: entries.map(toIntentData) }, { chooseApp, appId })
  if (!desktopStore.getWindowById(props.windowId)) return
  if (result.status === 'failed' || result.status === 'no-candidate') {
    notify(t(result.status === 'failed' ? 'core.desktop.intent.failed' : 'core.desktop.intent.noCandidate'), { type: 'warning' })
  }
  if (result.preferenceError) notify(t('core.desktop.intent.saveFailed'), { type: 'error' })
}

async function handleDoubleClick(entry: FileSystemEntry): Promise<void> {
  const targets = selection(entry)
  if (targets.length === 1 && entry.kind === 'directory') navigateTo(entry)
  else await launchEntries(targets)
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
  if (dialogs.active || dialogs.activeFor(props.windowId)
    || !desktopStore.visibleWindows.some(window => window.id === props.windowId)) return
  const detail = (event as CustomEvent<{ entry?: ClipboardEntry, target?: HTMLElement }>).detail
  if (detail.target && (!containerRef.value?.contains(detail.target) || detail.target.closest('[inert], [hidden]'))) return
  if (!detail.target && desktopStore.topWindow?.id !== props.windowId) return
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
function showProperties(entry: FileSystemEntry) {
  propertiesEntry.value = entry
  propertiesOpen.value = true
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
        onSelect: () => isDir ? createTab(entry) : void launchEntries([entry])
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

  const head = menu[0]
  if (head) {
    const targets = selection(entry)
    if (targets.every(target => resolveCandidates('open', toIntentData(target)).length)) {
      head.push({
        label: t('apps.fileManager.openWith'),
        icon: 'i-lucide-settings-2',
        onSelect: () => void launchEntries(targets, 'open', true)
      })
    }
    for (const [action, icon] of [['view', 'i-lucide-eye'], ['edit', 'i-lucide-pencil'], ['play', 'i-lucide-play']] as const) {
      if (targets.every(target => resolveCandidates(action, toIntentData(target)).some(candidate => candidate.specificity > 0))) {
        head.push({ label: t(`core.desktop.intent.action.${action}`), icon, onSelect: () => void launchEntries(targets, action) })
      }
    }
    if (targets.length === 1 && isDir) {
      const ownApp = desktopStore.getWindowById(props.windowId)?.appId
      for (const { app, specificity } of resolveCandidates('open', toIntentData(entry))) {
        if (!specificity || app.id === ownApp) continue
        head.push({
          label: t('apps.fileManager.openInApp', { app: te(app.nameKey) ? t(app.nameKey) : app.name }),
          icon: app.icon,
          onSelect: () => void launchEntries([entry], 'open', false, app.id)
        })
      }
    }
  }
  return menu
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

let resizeObserver: ResizeObserver | undefined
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
  if (!intentStore.hasPending(props.windowId)) createTab({ mountId, path })
  await fileSystem.restoreMounts()
})

useAppIntent(props.windowId, ({ items }, signal) => {
  for (const item of items) {
    signal.throwIfAborted()
    if (item.kind === 'directory') createTab(item.ref)
  }
})

onScopeDispose(() => {
  resizeObserver?.disconnect()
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

    <FileBrowserToolbar
      v-model:layout="currentLayout"
      v-model:sort="sort"
      v-model:search="searchQuery"
      v-model:recursive="recursiveSearch"
      :current="current"
      :can-back="!!activeTab?.backStack.length"
      :can-forward="!!activeTab?.forwardStack.length"
      :loading="isLoading"
      @navigate="navigateTo"
      @back="goBack"
      @forward="goForward"
      @up="goUp"
      @refresh="loadEntries()"
    >
      <template #actions>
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
      </template>
    </FileBrowserToolbar>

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
        <FileBrowserSidebar
          :current="current"
          :expanded="expanded"
          :tree-errors="treeErrors"
          :tree-rows="treeRows"
          :drive-menu="driveManager.items"
          @navigate="selectTreeLocation"
          @toggle="toggleTree"
        >
          <template #legacy-favorites>
            <UButton
              v-for="path in legacy"
              :key="path"
              block
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-link"
              :label="path"
              :title="t('apps.fileManager.legacyFavorite')"
              @click="assignFavorite(path)"
            />
          </template>
          <template #drive-heading="{ kind }">
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-plus"
              :aria-label="t(kind === 'internal' ? 'core.desktop.filesystem.create' : 'core.desktop.filesystem.addExternal')"
              :disabled="kind === 'internal' ? !fileSystem.isOpfsSupported.value : !fileSystem.isExternalSupported.value"
              @click="kind === 'internal' ? driveManager.create() : driveManager.addExternal()"
            />
          </template>
          <template #drive-actions="{ mount }">
            <UDropdownMenu :items="driveManager.items(mount)">
              <UButton
                size="xs"
                variant="ghost"
                color="neutral"
                icon="i-lucide-ellipsis"
                :aria-label="t('core.desktop.filesystem.options')"
              />
            </UDropdownMenu>
          </template>
        </FileBrowserSidebar>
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
              v-if="localError || browseError"
              icon="i-lucide-triangle-alert"
              color="error"
              variant="soft"
              :description="localError ?? toErrorMessage(browseError)"
              class="state-alert"
            />

            <FileBrowserEntries
              :entries="displayedEntries"
              :selected="selectedKeys"
              :layout="currentLayout"
              :available="!!activeMount?.available"
              :loading="isLoading || isSearching"
              :entry-menu="contextMenuItems"
              :favorite="isFavorite"
              @select="selectEntry"
              @activate="handleDoubleClick"
            />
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
.workspace-area {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

// Sidebar (macOS Finder / Windows 11 Explorer Sidebar)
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
