<script setup lang="ts">
import { affectsFileRef, fileRefKey } from '../../composables/useFileBrowser'
import type { FileBrowserLayout, FileBrowserLocation } from '../../composables/useFileBrowser'
import { sameFileRef } from '../../composables/useFileFavorites'
import { basenameFsPath, dirnameFsPath, isValidFsEntryName, joinFsPath } from '../../utils/filesystem-path'
import { DesktopFileSystemError, mapFileSystemError } from '../../utils/filesystem-types'
import { getFileVersion, sameFileVersion } from '../../utils/filesystem-version'
import type { FileRef, FileSystemEntry } from '../../utils/filesystem-types'
import { matchesFileDialogFormat, resolveFileSaveName } from '../../utils/file-dialog'
import type { FileDialogRequestOptions, FileDialogOutcome, FileDialogFormat } from '../../contracts/file-dialog'

const props = defineProps<{ requestId: number, windowId: string, file: FileDialogRequestOptions }>()
const dialogs = useWindowDialogStore()
const store = useFileDialogStore()
const desktop = useDesktopStore()
const fs = useFileSystem()
const message = useFileSystemMessages()
const { t } = useI18n()

const view = ref<FileBrowserLocation>()
const layout = ref<FileBrowserLayout>('grid')
const sidebarOverride = ref<boolean>()
const compact = ref(false)
const workspace = ref<HTMLElement>()
const sidebarOpen = computed(() => !compact.value || sidebarOverride.value === true)
const selected = ref<FileRef[]>([])
const selectedKeys = computed(() => new Set(selected.value.map(fileRefKey)))
const problems = ref(new Map<string, string>())
const error = ref('')
const busy = ref(false)
const name = ref(props.file.kind === 'save-file' ? props.file.options.suggestedName ?? '' : '')
const formats = computed(() => 'formats' in props.file.options ? props.file.options.formats ?? [] : [])
const selectedFormat = ref(formats.value[0]?.id ?? '')
const format = computed(() => formats.value.find(item => item.id === selectedFormat.value) ?? null)
const saveName = computed(() => resolveFileSaveName(name.value, format.value))
const saveTarget = computed<FileRef | undefined>(() => {
  if (!view.value || !saveName.value.valid) return
  return { mountId: view.value.current.mountId, path: joinFsPath(view.value.current.path, saveName.value.name) }
})
const isMulti = props.file.kind === 'open-files'
const isDirectory = props.file.kind === 'open-directory'
const isSave = props.file.kind === 'save-file'
const titles = { 'open-file': 'openFile', 'open-files': 'openFiles', 'open-directory': 'openDirectory', 'save-file': 'saveFile' } as const
const title = computed(() => props.file.options.title || t(`core.desktop.fileDialog.${titles[props.file.kind]}`))
const appId = desktop.getWindowById(props.windowId)?.appId
const mountName = (ref: FileRef) => fs.mounts.value.find(mount => mount.id === ref.mountId)?.name ?? ref.mountId
const displayPath = (ref: FileRef) => `${mountName(ref)}:${ref.path}`
let selectionVersion = 0
let editVersion = 0
let collisionVersion = 0

const browser = useFileBrowser(() => view.value, () => {
  if (!isMulti) selected.value = []
  error.value = ''
})
const { current, activeMount, displayedEntries, isLoading, isSearching, sort, expanded, treeErrors } = browser
const entries = computed(() => displayedEntries.value.filter(entry => matchesFileDialogFormat(entry, format.value)))
const workError = computed(() => {
  if (error.value) return error.value
  if (browser.error.value) return message(browser.error.value)
  if (!current.value || !fs.isRestored.value || activeMount.value?.available) return ''
  if (activeMount.value?.permission === 'denied' || activeMount.value?.permission === 'prompt') {
    return t('core.desktop.filesystem.errors.PERMISSION_DENIED')
  }
  return t('core.desktop.filesystem.unavailable')
})
const canSubmit = computed(() => !busy.value && !!current.value && !problems.value.size && (
  isSave
    ? !!saveTarget.value && !!activeMount.value?.available
    : isDirectory
      ? !!activeMount.value?.available
      : !!selected.value.length
))

function isAlive(): boolean {
  return dialogs.stackFor(props.windowId).some(item => item.id === props.requestId)
}
function isTop(): boolean {
  return dialogs.activeFor(props.windowId)?.id === props.requestId
}

async function selectLocation(target: FileRef): Promise<void> {
  if (busy.value) return
  browser.navigate(target)
  if (compact.value) sidebarOverride.value = false
  const mount = fs.mounts.value.find(item => item.id === target.mountId)
  if (mount?.kind !== 'external' || mount.available) return
  const version = editVersion
  try {
    await fs.refreshPermission(target.mountId)
  } catch (failure) {
    if (isAlive() && version === editVersion) error.value = message(failure)
  }
}

function selectable(entry: FileSystemEntry): boolean {
  return !isDirectory || entry.kind === 'directory'
}

function select(entry: FileSystemEntry, event: MouseEvent | KeyboardEvent): void {
  if (busy.value || !selectable(entry) || ('detail' in event && event.detail > 1)) return
  const target = { mountId: entry.mountId, path: entry.path }
  if (entry.kind === 'directory' && !isDirectory) {
    void selectLocation(target)
    return
  }
  if (isSave && entry.kind === 'file') name.value = entry.name
  if (isMulti) {
    selected.value = selectedKeys.value.has(fileRefKey(target))
      ? selected.value.filter(item => !sameFileRef(item, target))
      : [...selected.value, target]
  } else {
    selected.value = [target]
  }
}

function activate(entry: FileSystemEntry): void {
  if (busy.value || !selectable(entry)) return
  if (entry.kind === 'directory') {
    void selectLocation(entry)
    return
  }
  const target = { mountId: entry.mountId, path: entry.path }
  if (isSave) name.value = entry.name
  if (isMulti) {
    if (!selectedKeys.value.has(fileRefKey(target))) selected.value = [...selected.value, target]
    return
  }
  selected.value = [target]
  void confirm()
}

function remove(ref: FileRef): void {
  selected.value = selected.value.filter(item => !sameFileRef(ref, item))
}

async function checkSelection(ref: FileRef, selectedFormat: FileDialogFormat | null): Promise<string | undefined> {
  try {
    const entry = await fs.stat(ref)
    if (isDirectory && entry.kind !== 'directory') throw new DesktopFileSystemError('NOT_DIRECTORY', ref.path)
    if (!isDirectory && entry.kind !== 'file') throw new DesktopFileSystemError('NOT_FILE', ref.path)
    if (!matchesFileDialogFormat(entry, selectedFormat)) return t('core.desktop.fileDialog.invalid')
  } catch (failure) {
    return message(failure)
  }
}

async function validateSelected(): Promise<void> {
  const version = ++selectionVersion
  const snapshot = [...selected.value]
  const results = await Promise.all(snapshot.map(async ref => [fileRefKey(ref), await checkSelection(ref, format.value)] as const))
  if (version !== selectionVersion || !isAlive()) return
  problems.value = new Map(results.filter((entry): entry is readonly [string, string] => !!entry[1]))
}

watch([selected, format], () => {
  ++editVersion
  const keys = selectedKeys.value
  problems.value = new Map([...problems.value].filter(([key]) => keys.has(key)))
  if (!isSave) void validateSelected()
}, { flush: 'sync' })
watch([current, name], () => {
  ++editVersion
  error.value = ''
}, { flush: 'sync' })

const unsubscribe = fs.subscribe((change) => {
  if (saveTarget.value && affectsFileRef(change, saveTarget.value)) ++collisionVersion
  if (!isSave && selected.value.some(ref => affectsFileRef(change, ref))) void validateSelected()
  else if (isDirectory && !selected.value.length && current.value && affectsFileRef(change, current.value)) ++selectionVersion
})

async function createFolder(): Promise<void> {
  if (!current.value || busy.value || !isTop()) return
  const parent = { ...current.value }
  const input = await dialogs.prompt({
    windowId: props.windowId,
    title: t('core.desktop.fileBrowser.newFolder'),
    inputLabel: t('core.desktop.dialog.name'),
    confirmLabel: t('core.desktop.dialog.create'),
    validate: value => isValidFsEntryName(value.trim()) ? undefined : t('core.desktop.dialog.invalidName')
  }, props.requestId)
  if (input === null || !isTop() || !current.value || !sameFileRef(current.value, parent)) return
  try {
    await fs.mkdir({ mountId: parent.mountId, path: joinFsPath(parent.path, input.trim()) }, false, true)
  } catch (failure) {
    if (isTop() && current.value && sameFileRef(current.value, parent)) error.value = message(failure)
  }
}

function finish(result: FileDialogOutcome, remember: FileRef): void {
  if (!isTop()) return
  if (appId) void store.remember(appId, remember)
  dialogs.finishFile(props.requestId, result)
}

async function statDestination(parent: FileRef, target: FileRef): Promise<FileSystemEntry | undefined> {
  if ((await fs.stat(parent)).kind !== 'directory') throw new DesktopFileSystemError('NOT_DIRECTORY', parent.path)
  try {
    const entry = await fs.stat(target)
    if (entry.kind !== 'file') throw new DesktopFileSystemError('TYPE_CONFLICT', target.path)
    return entry
  } catch (failure) {
    if (mapFileSystemError(failure).code !== 'NOT_FOUND') throw failure
  }
}

async function confirmSave(parent: FileRef, stillCurrent: () => boolean): Promise<void> {
  const target = saveTarget.value
  const chosen = format.value
  if (!target) return
  const before = collisionVersion
  const existing = await statDestination(parent, target)
  const verify = props.file.kind === 'save-file' && props.file.options.verifyTargetVersion
  const expected = verify && existing ? await getFileVersion(await fs.readFileBlob(target)) : null
  if (!stillCurrent()) return
  if (existing) {
    const version = collisionVersion
    const approved = await dialogs.confirm({
      windowId: props.windowId,
      title: t('core.desktop.filesystem.replace'),
      description: t('core.desktop.filesystem.replaceConfirm', { name: displayPath(target) }),
      confirmLabel: t('core.desktop.filesystem.replace'),
      destructive: true
    }, props.requestId)
    if (!approved || !stillCurrent()) return
    const latest = await statDestination(parent, target)
    if (!stillCurrent()) return
    const latestVersion = expected && latest ? await getFileVersion(await fs.readFileBlob(target)) : null
    if (!stillCurrent()) return
    if ((expected && (!latestVersion || !sameFileVersion(expected, latestVersion)))
      || (latest && (version !== collisionVersion || latest.lastModified !== existing.lastModified || latest.size !== existing.size))) {
      error.value = t('core.desktop.fileDialog.locationChanged')
      return
    }
    finish({ file: target, format: chosen, overwrite: !!latest, ...(verify ? { expectedVersion: expected } : {}) }, parent)
  } else if (before === collisionVersion) {
    finish({ file: target, format: chosen, overwrite: false, ...(verify ? { expectedVersion: null } : {}) }, parent)
  } else {
    error.value = t('core.desktop.fileDialog.locationChanged')
  }
}

async function confirm(): Promise<void> {
  const place = current.value
  if (!place || !canSubmit.value || !isTop()) return
  busy.value = true
  error.value = ''
  const version = editVersion
  const stillCurrent = () => isTop() && version === editVersion
  try {
    if (isSave) {
      await confirmSave(place, stillCurrent)
      return
    }
    const validation = ++selectionVersion
    const refs = selected.value.length ? [...selected.value] : [place]
    const checks = await Promise.all(refs.map(async ref => [ref, await checkSelection(ref, format.value)] as const))
    if (!stillCurrent() || validation !== selectionVersion) return
    problems.value = new Map(checks.flatMap(([ref, issue]) => issue ? [[fileRefKey(ref), issue] as const] : []))
    if (problems.value.size) {
      if (isDirectory && !selected.value.length) {
        error.value = problems.value.get(fileRefKey(place)) ?? ''
        problems.value = new Map()
      }
      return
    }
    const first = refs[0]!
    const folder = isDirectory
      ? first
      : activeMount.value?.available && !browser.error.value
        ? place
        : { mountId: first.mountId, path: dirnameFsPath(first.path) }
    finish(isMulti ? refs : first, folder)
  } catch (failure) {
    if (stillCurrent()) error.value = message(failure)
  } finally {
    busy.value = false
  }
}

let observer: ResizeObserver | undefined
onMounted(async () => {
  if (workspace.value) {
    compact.value = workspace.value.clientWidth <= 520
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(([entry]) => {
        if (entry) compact.value = entry.contentRect.width <= 520
      })
      observer.observe(workspace.value)
    }
  }
  try {
    const folder = await store.initialDirectory(appId ?? '', props.file.options.initialDirectory)
    if (isAlive()) view.value = { current: folder, backStack: [], forwardStack: [], searchQuery: '', recursiveSearch: false }
  } catch (failure) {
    if (isAlive()) error.value = message(failure)
  }
})

onScopeDispose(() => {
  observer?.disconnect()
  unsubscribe()
  ++selectionVersion
})
</script>

<template>
  <form
    ref="workspace"
    class="file-dialog"
    @submit.prevent="confirm"
  >
    <header class="file-dialog-heading">
      <h2
        :id="`window-dialog-title-${requestId}`"
        class="min-w-0 truncate text-sm font-semibold"
      >
        {{ title }}
      </h2>
      <UButton
        size="xs"
        type="button"
        variant="ghost"
        color="neutral"
        icon="i-lucide-x"
        :aria-label="t('core.desktop.dialog.cancel')"
        @click="dialogs.cancel(requestId)"
      />
    </header>
    <FileBrowserToolbar
      v-if="view"
      v-model:layout="layout"
      v-model:sort="sort"
      v-model:search="view.searchQuery"
      v-model:recursive="view.recursiveSearch"
      :current="current"
      :can-back="!busy && !!view.backStack.length"
      :can-forward="!busy && !!view.forwardStack.length"
      :loading="isLoading"
      @navigate="selectLocation"
      @back="browser.back"
      @forward="browser.forward"
      @up="browser.up"
      @refresh="browser.refresh()"
    >
      <template #leading>
        <UButton
          v-if="compact"
          size="xs"
          type="button"
          variant="ghost"
          color="neutral"
          icon="i-lucide-panel-left"
          :aria-expanded="sidebarOpen"
          :aria-label="t(sidebarOpen ? 'core.desktop.fileDialog.hideSidebar' : 'core.desktop.fileDialog.showSidebar')"
          @click="sidebarOverride = !sidebarOpen"
        />
      </template>
      <template #actions>
        <UButton
          size="xs"
          type="button"
          variant="ghost"
          color="neutral"
          icon="i-lucide-folder-plus"
          :disabled="busy || !activeMount?.available"
          :aria-label="t('core.desktop.fileBrowser.newFolder')"
          @click="createFolder"
        />
      </template>
    </FileBrowserToolbar>
    <div class="file-dialog-workspace">
      <FileBrowserSidebar
        v-show="sidebarOpen"
        class="file-dialog-sidebar"
        :current="current"
        :expanded="expanded"
        :tree-errors="treeErrors"
        :tree-rows="browser.treeRows"
        @navigate="selectLocation"
        @toggle="browser.toggleTree"
      />
      <div class="file-dialog-listing">
        <UAlert
          v-if="workError"
          class="mb-2"
          variant="soft"
          color="error"
          icon="i-lucide-circle-alert"
          :description="workError"
        />
        <FileBrowserEntries
          :entries="entries"
          :selected="selectedKeys"
          :layout="layout"
          :available="!!activeMount?.available"
          :loading="(!view && !workError) || isLoading || isSearching"
          :selectable="selectable"
          @select="select"
          @activate="activate"
        />
      </div>
    </div>
    <footer class="file-dialog-footer">
      <details
        v-if="isMulti && selected.length"
        :open="!!problems.size || undefined"
        class="file-dialog-selection"
      >
        <summary class="cursor-pointer">
          {{ t('core.desktop.fileDialog.selected', { count: selected.length }) }}
        </summary>
        <ul :aria-label="t('core.desktop.fileDialog.selection')">
          <li
            v-for="ref in selected"
            :key="fileRefKey(ref)"
            class="flex items-start justify-between gap-2"
          >
            <div class="min-w-0 wrap-anywhere">
              {{ displayPath(ref) }}
              <p
                v-if="problems.has(fileRefKey(ref))"
                class="text-error"
              >
                {{ problems.get(fileRefKey(ref)) }}
              </p>
            </div>
            <UButton
              type="button"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              :aria-label="t('core.desktop.fileDialog.remove', { name: basenameFsPath(ref.path) })"
              @click="remove(ref)"
            />
          </li>
        </ul>
      </details>
      <div
        v-if="!isMulti && selected[0] && problems.size"
        class="flex items-center justify-between gap-2 text-error"
      >
        <span>{{ problems.get(fileRefKey(selected[0])) }}</span>
        <UButton
          type="button"
          size="xs"
          color="neutral"
          variant="soft"
          :label="t('core.desktop.fileDialog.clearSelection')"
          @click="selected = []"
        />
      </div>
      <div class="file-dialog-fields">
        <UFormField
          v-if="isSave"
          :label="t('core.desktop.fileDialog.name')"
          :error="name.trim() && !saveName.valid ? t('core.desktop.dialog.invalidName') : undefined"
        >
          <UInput
            v-model="name"
            class="w-full"
            data-dialog-initial
          />
        </UFormField>
        <UFormField
          v-if="formats.length"
          :label="t('core.desktop.fileDialog.format')"
        >
          <USelect
            v-model="selectedFormat"
            :items="formats.map(item => ({ label: item.label, value: item.id }))"
            :portal="false"
            class="w-full"
          />
        </UFormField>
      </div>
      <p
        v-if="saveTarget"
        class="wrap-anywhere text-muted"
      >
        {{ t('core.desktop.fileDialog.destination', { location: displayPath(saveTarget) }) }}
      </p>
      <p
        v-if="isSave && saveName.mismatch"
        class="text-warning"
        role="status"
      >
        {{ t('core.desktop.fileDialog.formatMismatch') }}
      </p>
      <div class="flex flex-wrap justify-end gap-2">
        <UButton
          v-if="isDirectory && selected[0]"
          type="button"
          size="sm"
          color="neutral"
          variant="ghost"
          :disabled="busy || !!problems.size"
          :label="t('core.desktop.fileDialog.open')"
          @click="selectLocation(selected[0])"
        />
        <UButton
          type="button"
          size="sm"
          color="neutral"
          variant="soft"
          :label="t('core.desktop.dialog.cancel')"
          @click="dialogs.cancel(requestId)"
        />
        <UButton
          type="submit"
          size="sm"
          :disabled="!canSubmit"
          :loading="busy"
          :label="t(isSave ? 'core.desktop.fileDialog.save' : isDirectory ? 'core.desktop.fileDialog.choose' : 'core.desktop.fileDialog.open')"
        />
      </div>
    </footer>
  </form>
</template>

<style scoped>
.file-dialog { display: flex; flex-direction: column; height: 100%; min-width: 0; }
.file-dialog-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.3rem 0.55rem;
  border-bottom: 1px solid var(--ui-border);
}
.file-dialog-workspace { display: flex; position: relative; flex: 1; min-height: 0; }
.file-dialog-workspace > .file-dialog-sidebar { width: min(12rem, 40%); flex: none; }
.file-dialog-listing { flex: 1; min-width: 0; overflow: auto; padding: 0.4rem; }
.file-dialog-footer {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  max-height: 55%;
  overflow: auto;
  border-top: 1px solid var(--ui-border);
  padding: 0.4rem;
  font-size: 0.75rem;
}
.file-dialog-fields { display: flex; flex-wrap: wrap; align-items: start; gap: 0.4rem; }
.file-dialog-fields > * { flex: 1 1 8rem; min-width: 0; }
.file-dialog-selection ul { max-height: 5rem; overflow: auto; }
@container (max-width: 520px) {
  .file-dialog-workspace > .file-dialog-sidebar {
    position: absolute;
    z-index: 20;
    inset-block: 0;
    inset-inline-start: 0;
    width: min(14rem, 75%);
    background: var(--ui-bg);
    box-shadow: 4px 0 12px rgb(0 0 0 / 18%);
  }
}
@container window-dialog (max-height: 300px) {
  .file-dialog { height: auto; min-height: 100%; }
  .file-dialog-workspace { flex: none; min-height: 6rem; }
  .file-dialog-workspace > .file-dialog-sidebar { height: auto; max-height: 9rem; }
  .file-dialog-listing, .file-dialog-footer { overflow: visible; }
  .file-dialog-footer { max-height: none; }
}
@container window-dialog (max-height: 300px) and (max-width: 520px) {
  .file-dialog-workspace { flex-direction: column; }
  .file-dialog-workspace > .file-dialog-sidebar { position: static; width: 100%; box-shadow: none; }
}
</style>
