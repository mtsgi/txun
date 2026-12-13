import { reactive, shallowReactive } from 'vue'
import { EditorSelection } from '@codemirror/state'
import { affectsFileRef, fileRefKey } from '#layers/txunos-core/app/composables/useFileBrowser'
import { basenameFsPath, dirnameFsPath, normalizeFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { getFileVersion, sameFileVersion } from '#layers/txunos-core/app/utils/filesystem-version'
import { mapFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import type { FileRef, FileVersion } from '#layers/txunos-core/app/utils/filesystem-types'
import type { WindowCloseApproval, WindowCloseContext } from '#layers/txunos-core/app/utils/window-close'
import type { WindowDialogApi } from '#layers/txunos-core/app/composables/useWindowDialog'
import type { FileDialogApi, FileDialogFormat } from '#layers/txunos-core/app/composables/useFileDialog'
import { EditorDocument, newViewState, restoreSelection, serializeText, snapshotText } from './document'
import type { Tab } from './document'
import { encodings, encodingLabels, encodeText, parseText, TextEncodingError } from './encoding'
import type { DecodedText, Encoding } from './encoding'
import { confirmFileBytes, editorFile } from './file-io'
import { createFileOperations } from './file-operations'
import { fileConditions } from './formats'
import { createSessionStorage } from './session'
import type { EditorSession, SessionWindow } from './session'
import { defaultSettings } from './settings'
import type { ShortcutOverrides } from './shortcuts'

interface EditorWindow {
  id: string
  tabs: Tab[]
  active: string
  dialog: WindowDialogApi
  fileDialog: FileDialogApi
  message: string
  progress?: { bytes: number, total: number, cancel: () => void }
  cancelRead?: () => void
  captureView?: () => void
}

type PendingRestore = { id: string, record: SessionWindow, documents: Map<string, EditorDocument> }

const workspaces = new WeakMap<ReturnType<typeof useNuxtApp>, ReturnType<typeof createWorkspace>>()

export function useEditorWorkspace() {
  const app = useNuxtApp()
  let existing = workspaces.get(app)
  if (!existing) {
    existing = createWorkspace()
    workspaces.set(app, existing)
  }
  return existing
}

function createWorkspace() {
  const fs = useFileSystem()
  const desktop = useDesktopStore()
  const { saveState, loadState } = useAppStorage('text-editor')
  const { t } = useI18n()
  const { notify } = useDesktopNotification()
  const windows = shallowReactive(new Map<string, EditorWindow>())
  const files = new Map<string, EditorDocument>()
  const listeners = new Map<Tab, () => void>()
  const writes = new Set<string>()
  const fileOperations = createFileOperations()
  const session = createSessionStorage()
  const drafts = shallowRef<EditorSession[]>([])
  const settings = reactive({ ...defaultSettings })
  const shortcuts = reactive<ShortcutOverrides>({})
  const storageError = ref(false)
  const pendingRestore = new Map<string, PendingRestore>()
  const closing = new WeakSet<WindowCloseContext>()
  let promptShown = false
  let checkpointTail = Promise.resolve()
  let closeTail = Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined
  let scheduledAt = 0
  let restoreCaptures: Map<string, Awaited<ReturnType<typeof read>>> | undefined

  const ready = fs.restoreMounts()
  void loadState<{ settings: typeof defaultSettings, shortcuts: ShortcutOverrides }>('text-editor:preferences:v1').then((saved) => {
    if (saved) {
      Object.assign(settings, saved.settings)
      Object.assign(shortcuts, saved.shortcuts)
    }
    watch([settings, shortcuts], () => {
      void saveState('text-editor:preferences:v1', { settings, shortcuts }).catch(reportStorageFailure)
    })
  }).catch(reportStorageFailure)

  function reportStorageFailure() {
    if (!storageError.value) notify(t('apps.textEditor.recoveryFailed'), { type: 'error' })
    storageError.value = true
  }

  function errorText(error: unknown) {
    if (error instanceof TextEncodingError) return t('apps.textEditor.encodingError')
    return errorForCode(mapFileSystemError(error).code)
  }

  function errorForCode(code: string) {
    const key = 'core.desktop.filesystem.errors.' + code
    const translated = t(key)
    return translated === key ? t('apps.textEditor.errorGeneric') : translated
  }

  function register(id: string, dialog: WindowDialogApi, fileDialog: FileDialogApi): EditorWindow {
    const window = shallowReactive<EditorWindow>({ id, tabs: shallowReactive([]), active: '', dialog, fileDialog, message: '' })
    windows.set(id, window)
    const restored = pendingRestore.get(id)
    if (restored) {
      populate(window, restored.record, restored.documents)
      pendingRestore.delete(id)
    }
    return window
  }

  function unregister(window: EditorWindow) {
    window.cancelRead?.()
    windows.delete(window.id)
    for (const tab of window.tabs) {
      listeners.get(tab)?.()
      listeners.delete(tab)
      forget(tab.document)
    }
    schedule()
  }

  function addTab(window: EditorWindow, document: EditorDocument): Tab {
    const tab = shallowReactive<Tab>({ id: crypto.randomUUID(), document, view: reactive(newViewState()), preferences: reactive({}) })
    window.tabs.push(tab)
    trackView(tab)
    window.active = tab.id
    schedule()
    return tab
  }

  function trackView(tab: Tab) {
    listeners.get(tab)?.()
    listeners.set(tab, tab.document.attach(tab.id + ':hidden', (changes, _selection, reset) => {
      if (tab.hasEditor) return
      tab.view.selection = reset
        ? restoreSelection(tab.view, tab.document.state.doc.length).toJSON()
        : EditorSelection.fromJSON(tab.view.selection).map(changes).toJSON()
    }))
  }

  function blank(window: EditorWindow, text = '', filename = 'untitled.md', dirty = false) {
    return addTab(window, new EditorDocument(crypto.randomUUID(), filename, {
      ...parseText(text), encoding: 'utf8', bom: false
    }, !dirty))
  }

  function forget(document: EditorDocument) {
    if (!document.file || [...windows.values()].some(window => window.tabs.some(tab => tab.document === document))) return
    if ([...pendingRestore.values()].some(restore => restore.documents.has(document.id))) return
    const key = fileRefKey(document.file)
    if (files.get(key) === document) files.delete(key)
  }

  async function inspect(file: FileRef): Promise<FileVersion | null> {
    try {
      return await getFileVersion(await fs.readFileBlob(file))
    } catch (error) {
      if (mapFileSystemError(error).code === 'NOT_FOUND') return null
      throw error
    }
  }

  async function read(window: EditorWindow, file: FileRef, options: { signal?: AbortSignal, encoding?: Encoding, confirm?: boolean } = {}) {
    const controller = new AbortController()
    const { signal } = controller
    const abort = () => controller.abort()
    options.signal?.addEventListener('abort', abort, { once: true })
    if (options.signal?.aborted) abort()
    window.cancelRead = abort
    try {
      const blob = await fs.readFileBlob(file)
      signal.throwIfAborted()
      if (options.confirm && blob.size >= confirmFileBytes && !await window.dialog.confirm({
        title: t('apps.textEditor.largeTitle'),
        description: t('apps.textEditor.largeDescription', { size: Math.ceil(blob.size / 1024 / 1024) })
      })) return
      window.progress = shallowReactive({ bytes: 0, total: blob.size, cancel: abort })
      const progress = window.progress
      const captured = await editorFile(blob, signal, (bytes) => {
        progress.bytes = bytes
      })
      try {
        return { decoded: captured.decode(options.encoding), version: captured.version }
      } catch (error) {
        if (!(error instanceof TextEncodingError) || options.encoding) throw error
        const encoding = await window.dialog.choose({
          title: t('apps.textEditor.encodingError'),
          choices: encodings.map(id => ({ id, label: encodingLabels[id] }))
        })
        signal.throwIfAborted()
        if (encoding) return { decoded: captured.decode(encoding as Encoding), version: captured.version }
      }
    } finally {
      options.signal?.removeEventListener('abort', abort)
      if (window.cancelRead === abort) {
        window.cancelRead = undefined
        window.progress = undefined
      }
    }
  }

  async function withOpenFiles<T>(keys: readonly string[], operation: () => T | Promise<T>): Promise<T> {
    while (true) {
      const result = await fileOperations.run<{ closed: Promise<void> } | { value: T }>(keys, async () => {
        // A close guard may need to save while this request is waiting for it.
        if (keys.some(key => files.get(key)?.locked)) return { closed: closeTail }
        return { value: await operation() }
      })
      if ('value' in result) return result.value
      await result.closed
    }
  }

  async function open(window: EditorWindow, file: FileRef, signal?: AbortSignal) {
    const ref = { ...file, path: normalizeFsPath(file.path) }
    const key = fileRefKey(ref)
    window.message = ''
    try {
      await ready
      await withOpenFiles([key], async () => {
        signal?.throwIfAborted()
        if (windows.get(window.id) !== window) return
        let document = files.get(key)
        if (!document) {
          const result = await read(window, ref, { signal, confirm: true })
          if (!result || signal?.aborted || windows.get(window.id) !== window) return
          document = files.get(key)
          if (!document) {
            document = new EditorDocument(crypto.randomUUID(), basenameFsPath(ref.path), result.decoded)
            document.file = ref
            document.version = result.version
            document.size = result.version.size
            files.set(key, document)
          }
        }
        const existing = window.tabs.find(tab => tab.document === document)
        if (existing) {
          window.active = existing.id
          schedule()
        } else {
          addTab(window, document)
        }
      })
    } catch (error) {
      if (!signal?.aborted && !(error instanceof DOMException && error.name === 'AbortError')) window.message = errorText(error)
    }
  }

  function dialogFormats(): FileDialogFormat[] {
    return [
      { id: 'text', label: t('apps.textEditor.supportedFiles'), ...fileConditions, defaultExtension: 'md' },
      { id: 'all', label: t('apps.textEditor.allFiles'), allFiles: true }
    ]
  }

  async function openFiles(window: EditorWindow, single = false) {
    const options = { formats: dialogFormats() }
    const picked = single ? [await window.fileDialog.openFile(options)] : await window.fileDialog.openFiles(options)
    for (const file of picked ?? []) if (file) await open(window, file)
  }

  async function reload(window: EditorWindow, document: EditorDocument, encoding?: Encoding, checked = false) {
    if (!document.file || document.locked || document.saving) return false
    const file = document.file
    const revision = document.revision
    if (document.dirty && (checked || !await window.dialog.confirm({
      title: t('apps.textEditor.reload'),
      description: t('apps.textEditor.discardConfirm', { name: document.name }),
      destructive: true
    }))) return false
    try {
      const result = await read(window, file, { encoding, confirm: true })
      if (!result || document.revision !== revision || document.locked || document.saving || document.file !== file) return false
      document.replace(result.decoded, result.version)
      window.message = ''
      schedule()
      return true
    } catch (error) {
      window.message = errorText(error)
      return false
    }
  }

  async function save(window: EditorWindow, tab: Tab, mode: 'save' | 'as' | 'overwrite' = 'save'): Promise<boolean> {
    const document = tab.document
    if (document.saving || document.locked) return false
    const snapshot = document.state
    const contents = snapshotText(snapshot)
    const writeId = crypto.randomUUID()
    let target = document.file
    let expected = document.version
    document.saving = true
    window.message = ''
    try {
      let overwrite = !!target
      if (target && mode === 'save' && document.conflict) {
        const action = await window.dialog.choose({
          title: t('apps.textEditor.conflict'),
          choices: [
            { id: 'overwrite', label: t('apps.textEditor.overwrite'), destructive: true },
            { id: 'as', label: t('apps.textEditor.saveAs') }
          ]
        })
        if (!action) return false
        mode = action === 'overwrite' ? 'overwrite' : 'as'
      }
      if (!target || mode === 'as') {
        const picked = await window.fileDialog.saveFile({
          suggestedName: document.name,
          initialDirectory: target && { mountId: target.mountId, path: dirnameFsPath(target.path) },
          formats: document.file ? dialogFormats().reverse() : dialogFormats(),
          verifyTargetVersion: true
        })
        if (!picked) return false
        target = picked.file
        expected = picked.expectedVersion ?? undefined
        overwrite = picked.overwrite
      } else if (mode === 'overwrite') {
        const observed = await inspect(target)
        if (!await window.dialog.confirm({
          title: t('apps.textEditor.overwrite'),
          description: t('apps.textEditor.overwriteDescription', { name: document.name }),
          destructive: true
        })) return false
        expected = observed ?? undefined
        overwrite = observed !== null
      }
      const destination = { ...target, path: normalizeFsPath(target.path) }
      const key = fileRefKey(destination)
      return await fileOperations.run([key], async () => {
        if (document.locked || windows.get(window.id) !== window || !window.tabs.includes(tab) || tab.document !== document) return false
        let other: EditorDocument | undefined
        const existing = files.get(key)
        if (existing && existing !== document) {
          if (existing.dirty || existing.saving || existing.locked) {
            window.message = t('apps.textEditor.destinationDirty')
            return false
          }
          other = existing
          other.locked = true
        }
        writes.add(writeId)
        try {
          const output = encodeText(serializeText(contents), contents.encoding, contents.bom)
          const written = await getFileVersion(new File([output], document.name))
          restoreCaptures?.delete(key)
          await fs.writeFile(destination, output, { expectedVersion: expected ?? null, overwrite, writeId })
          const resulting = await inspect(destination)
          if (!resulting || resulting.digest !== written.digest || resulting.size !== written.size) {
            document.conflict = { kind: 'changed' }
            window.message = t('apps.textEditor.conflict')
            return false
          }
          const name = basenameFsPath(destination.path)
          if (!other && (!document.file || fileRefKey(document.file) === key)) {
            document.file = destination
            document.name = name
            document.version = resulting
            document.size = resulting.size
            document.markSaved(snapshot)
            document.conflict = undefined
            files.set(key, document)
            forget(document)
          } else {
            const saved = other ?? new EditorDocument(crypto.randomUUID(), name, contents)
            saved.adopt(document.state, snapshot, resulting)
            saved.file = destination
            saved.name = name
            if (windows.get(window.id) === window && window.tabs.includes(tab)) {
              tab.document = saved
              trackView(tab)
            }
            files.set(key, saved)
            forget(document)
            forget(saved)
          }
          schedule()
          return true
        } finally {
          if (other) other.locked = false
          writes.delete(writeId)
        }
      })
    } catch (error) {
      if (mapFileSystemError(error).code === 'FILE_CHANGED') {
        if (target && document.file && fileRefKey(target) === fileRefKey(document.file)) document.conflict = { kind: 'changed' }
        window.message = t('apps.textEditor.conflict')
      } else {
        window.message = errorText(error)
      }
      return false
    } finally {
      document.saving = false
    }
  }

  const checking = new Map<string, Promise<void>>()

  function recheck(document: EditorDocument) {
    const file = document.file
    if (!file || document.locked) return
    const key = fileRefKey(file)
    const previous = checking.get(key) ?? Promise.resolve()
    const task = previous.then(async () => {
      if (document.file !== file || document.locked) return
      const version = await inspect(file)
      if (document.file !== file || document.locked) return
      if (!version) {
        if (document.conflict?.kind !== 'moved') document.conflict = { kind: 'missing' }
        return
      }
      if (document.version && sameFileVersion(document.version, version)) {
        document.conflict = undefined
        return
      }
      if (document.dirty || document.saving) {
        document.conflict = { kind: 'changed' }
        return
      }
      const window = [...windows.values()].find(item => item.tabs.some(tab => tab.document === document))
      if (window && !await reload(window, document, undefined, true) && document.file === file) document.conflict = { kind: 'changed' }
    }).catch(() => {
      if (document.file === file) document.conflict = { kind: 'unavailable' }
    }).finally(() => {
      if (checking.get(key) === task) checking.delete(key)
    })
    checking.set(key, task)
  }

  const unsubscribeWindows = desktop.$subscribe(() => {
    for (const [id, restore] of pendingRestore) {
      if (desktop.getWindowById(id)) continue
      pendingRestore.delete(id)
      for (const doc of restore.documents.values()) forget(doc)
    }
  }, { detached: true })

  const unsubscribe = fs.subscribe((change) => {
    if ('writeId' in change && change.writeId && writes.has(change.writeId)) return
    for (const document of files.values()) {
      const file = document.file
      if (!file || !affectsFileRef(change, file)) continue
      if ('source' in change && affectsFileRef({ kind: 'delete', target: change.source }, file)) {
        document.conflict = {
          kind: 'moved',
          target: {
            mountId: change.target.mountId,
            path: normalizeFsPath(change.target.path + file.path.slice(change.source.path.length))
          }
        }
      }
      recheck(document)
    }
  })

  function focus() {
    for (const document of files.values()) recheck(document)
  }

  function workspaceSnapshot(excluded = new Set<Tab>()): EditorSession {
    const documents = new Map<string, EditorSession['documents'][number]>()
    const records: SessionWindow[] = []
    for (const window of windows.values()) {
      const tabs = window.tabs.filter(tab => !excluded.has(tab))
      if (!tabs.length) continue
      const position = desktop.getWindowById(window.id)
      records.push({
        active: Math.max(0, tabs.findIndex(tab => tab.id === window.active)),
        tabs: tabs.map((tab) => {
          const doc = tab.document
          if (!documents.has(doc.id)) {
            documents.set(doc.id, {
              id: doc.id,
              name: doc.name,
              file: doc.file ? { ...doc.file } : undefined,
              version: doc.version ? { ...doc.version } : undefined,
              draft: doc.dirty || !doc.file ? snapshotText(doc.state) : undefined
            })
          }
          return {
            documentId: doc.id,
            preferences: { ...tab.preferences },
            view: { ...tab.view, selection: JSON.parse(JSON.stringify(tab.view.selection)) }
          }
        }),
        bounds: position && { x: position.x, y: position.y, width: position.width, height: position.height, virtualDesktopId: position.virtualDesktopId }
      })
    }
    for (const restore of pendingRestore.values()) {
      records.push(restore.record)
      for (const [id, doc] of restore.documents) {
        if (documents.has(id) || !restore.record.tabs.some(tab => tab.documentId === id)) continue
        documents.set(id, {
          id, name: doc.name, file: doc.file, version: doc.version,
          draft: doc.dirty || !doc.file ? snapshotText(doc.state) : undefined
        })
      }
    }
    return { id: session.id, schema: 1, updated: Date.now(), windows: records, documents: [...documents.values()] }
  }

  function checkpoint(excluded?: Set<Tab>, consume?: EditorSession): Promise<boolean> {
    if (timer) clearTimeout(timer)
    timer = undefined
    scheduledAt = 0
    const task = checkpointTail.then(async () => {
      try {
        await session.write(workspaceSnapshot(excluded), consume)
        storageError.value = false
        return true
      } catch {
        reportStorageFailure()
        return false
      }
    })
    checkpointTail = task.then(() => {})
    return task
  }

  function schedule() {
    if (timer) clearTimeout(timer)
    scheduledAt ||= Date.now()
    timer = setTimeout(() => {
      void checkpoint()
    }, Math.max(0, Math.min(750, 3000 - (Date.now() - scheduledAt))))
  }

  function hidden() {
    if (document.visibilityState === 'hidden') pagehide()
  }
  function pagehide() {
    for (const window of windows.values()) window.captureView?.()
    if (timer) void checkpoint()
  }
  window.addEventListener('focus', focus)
  window.addEventListener('pagehide', pagehide)
  document.addEventListener('visibilitychange', hidden)
  const app = useNuxtApp()
  const detach = onStorageClear((id, area) => {
    if (id === 'text-editor' && area === 'data') {
      workspaces.delete(app)
      dispose()
    }
  })
  app.vueApp.onUnmount(dispose)
  function dispose() {
    detach()
    clearTimeout(timer)
    unsubscribe()
    unsubscribeWindows()
    session.release()
    window.removeEventListener('focus', focus)
    window.removeEventListener('pagehide', pagehide)
    document.removeEventListener('visibilitychange', hidden)
  }

  function reserveClose() {
    const previous = closeTail
    let release!: () => void
    const completion = new Promise<void>((resolve) => {
      release = resolve
    })
    closeTail = previous.then(() => completion)
    return { previous, release }
  }

  async function prepareClose(targets: () => [EditorWindow, Tab][], context?: WindowCloseContext): Promise<false | WindowCloseApproval> {
    const pairs = targets()
    const affected = new Set(pairs.map(([, tab]) => tab))
    const documents = [...new Set(pairs.map(([, tab]) => tab.document))]
    const hasSurvivor = (doc: EditorDocument) => [...windows.values()].some(window =>
      window.tabs.some(tab => tab.document === doc && !affected.has(tab)))
    || [...pendingRestore.values()].some(restore => restore.documents.has(doc.id) && !context?.windowIds.includes(restore.id))
    const decisions = new Map<EditorDocument, number>()
    for (const doc of documents) {
      if (hasSurvivor(doc) || !doc.dirty) continue
      const target = pairs.find(([, tab]) => tab.document === doc)
      if (!target) return false
      const [window, tab] = target
      context?.present(window.id)
      const revision = doc.revision
      const choice = await window.dialog.choose({
        title: t('apps.textEditor.unsaved'),
        description: t('apps.textEditor.closeDescription', { name: doc.name }),
        choices: [
          { id: 'save', label: t('apps.textEditor.save') },
          { id: 'discard', label: t('apps.textEditor.discardChanges'), destructive: true }
        ]
      })
      if (!choice || revision !== doc.revision) return false
      if (choice === 'save') {
        if (!await save(window, tab) || tab.document.dirty) return false
      } else {
        decisions.set(doc, revision)
      }
    }
    const locked = new Set<EditorDocument>()
    const validate = () => {
      const current = targets()
      return (context?.isCurrent() ?? true) && current.length === affected.size && current.every(([, tab]) => affected.has(tab)
        && (!tab.document.locked || locked.has(tab.document)) && (
        hasSurvivor(tab.document) || (!tab.document.saving && (!tab.document.dirty || decisions.get(tab.document) === tab.document.revision))
      ))
    }
    let staged = false
    return {
      validate,
      async commit() {
        if (!validate()) return false
        for (const [, tab] of pairs) {
          tab.document.locked = true
          locked.add(tab.document)
        }
        staged = await checkpoint(affected)
        if (!staged || !validate()) {
          schedule()
          return false
        }
        return true
      },
      settled(closed) {
        for (const doc of locked) doc.locked = false
        if (staged && !closed) void checkpoint()
      }
    }
  }

  async function closeWindow(context: WindowCloseContext): Promise<boolean | WindowCloseApproval> {
    if (closing.has(context)) return true
    closing.add(context)
    const { previous, release } = reserveClose()
    await previous
    try {
      const approval = await prepareClose(() => context.windowIds.flatMap((id) => {
        const target = windows.get(id)
        return target ? target.tabs.map((tab): [EditorWindow, Tab] => [target, tab]) : []
      }), context)
      if (!approval) {
        release()
        return false
      }
      return { ...approval, settled(closed) {
        approval.settled?.(closed)
        release()
      } }
    } catch (error) {
      release()
      throw error
    }
  }

  async function closeTab(window: EditorWindow, tab: Tab) {
    const { previous, release } = reserveClose()
    await previous
    let approval: false | WindowCloseApproval | undefined
    let closed = false
    try {
      approval = await prepareClose(() => window.tabs.includes(tab) ? [[window, tab]] : [])
      if (!approval || approval.validate?.() === false || !await approval.commit?.()) return
      const index = window.tabs.indexOf(tab)
      if (index < 0) return
      window.tabs.splice(index, 1)
      listeners.get(tab)?.()
      listeners.delete(tab)
      if (window.active === tab.id) window.active = window.tabs[Math.min(index, window.tabs.length - 1)]?.id ?? ''
      forget(tab.document)
      closed = true
    } finally {
      if (approval) approval.settled?.(closed)
      release()
    }
  }

  async function findRecovery(normalLaunch = false) {
    if (normalLaunch && promptShown) return false
    try {
      drafts.value = await session.list()
      if (normalLaunch) promptShown = true
      return drafts.value.length > 0
    } catch {
      reportStorageFailure()
      return false
    }
  }

  function populate(window: EditorWindow, record: SessionWindow, documents: Map<string, EditorDocument>) {
    const list = record.tabs.flatMap((item) => {
      const doc = documents.get(item.documentId)
      if (!doc) return []
      const tab = addTab(window, doc)
      Object.assign(tab.preferences, item.preferences)
      Object.assign(tab.view, item.view)
      return [tab]
    })
    const active = list[record.active]
    if (active) window.active = active.id
  }

  function restoreWindows(window: EditorWindow, source: EditorSession, captures: Map<string, Awaited<ReturnType<typeof read>>>) {
    const documents = new Map<string, EditorDocument>()
    for (const record of source.documents) {
      const key = record.file && fileRefKey(record.file)
      const existing = key ? files.get(key) : undefined
      if (existing && !record.draft) {
        documents.set(record.id, existing)
        continue
      }
      const captured = key ? captures.get(key) : undefined
      const decoded: DecodedText = record.draft ?? captured?.decoded ?? { ...parseText(''), encoding: 'utf8', bom: false }
      const filename = existing ? record.name + ' (' + t('apps.textEditor.recovered') + ')' : record.name
      const doc = new EditorDocument(crypto.randomUUID(), filename, decoded, !record.draft)
      if (!existing && key && record.file) {
        doc.file = { ...record.file, path: normalizeFsPath(record.file.path) }
        doc.version = record.draft ? record.version : captured?.version
        doc.size = captured?.version.size ?? 0
        if (!captured || (record.draft && (!record.version || !sameFileVersion(record.version, captured.version)))) {
          doc.conflict = { kind: captured ? 'changed' : 'unavailable' }
        }
        files.set(key, doc)
      }
      documents.set(record.id, doc)
    }
    const [first, ...remaining] = source.windows
    if (first) {
      const initial = window.tabs.length === 1 ? window.tabs[0] : undefined
      if (initial && !initial.document.file && !initial.document.dirty && initial.document.state.doc.length === 0) {
        window.tabs.splice(0, 1)
        listeners.get(initial)?.()
        listeners.delete(initial)
      }
      populate(window, first, documents)
    }
    const meta = desktop.apps.find(app => app.id === 'text-editor')
    if (meta) {
      for (const record of remaining) {
        const bounds = record.bounds
        const id = desktop.openWindow(meta, {
          ...bounds,
          virtualDesktopId: bounds && desktop.virtualDesktops.some(item => item.id === bounds.virtualDesktopId)
            ? bounds.virtualDesktopId
            : desktop.activeVirtualDesktopId,
          args: { editorRestore: true }
        })
        const refs = new Map<string, EditorDocument>()
        const tabs = record.tabs.flatMap((item) => {
          const restoredDoc = documents.get(item.documentId)
          if (!restoredDoc) return []
          refs.set(restoredDoc.id, restoredDoc)
          return [{ ...item, documentId: restoredDoc.id }]
        })
        pendingRestore.set(id, { id, documents: refs, record: { ...record, tabs } })
      }
    }
    for (const doc of documents.values()) forget(doc)
  }

  async function restore(window: EditorWindow, source: EditorSession) {
    if (restoreCaptures) return false
    const captures = new Map<string, Awaited<ReturnType<typeof read>>>()
    restoreCaptures = captures
    try {
      const didRestore = await session.claim(source, async (consume) => {
        await ready
        const targets = new Map<string, FileRef>()
        for (const { file } of source.documents) {
          if (file) targets.set(fileRefKey(file), { ...file, path: normalizeFsPath(file.path) })
        }
        const keys = [...targets.keys()]
        while (true) {
          const missing = await withOpenFiles(keys, () => {
            if (windows.get(window.id) !== window) return
            const unread = keys.filter(key => !files.has(key) && !captures.has(key))
            if (unread.length) return unread
            restoreWindows(window, source, captures)
            return []
          })
          if (!missing) return false
          if (!missing.length) break
          for (const key of missing) {
            await withOpenFiles([key], async () => {
              if (!files.has(key) && windows.get(window.id) === window) {
                captures.set(key, await read(window, targets.get(key)!, { confirm: true }).catch(() => undefined))
              }
            })
          }
        }
        return checkpoint(undefined, consume)
      })
      if (didRestore) await findRecovery()
      return didRestore === true
    } catch {
      reportStorageFailure()
      return false
    } finally {
      restoreCaptures = undefined
    }
  }

  return {
    settings, shortcuts, drafts, ready, storageError,
    register, unregister, blank, open, openFiles, save, reload, closeWindow, closeTab, schedule, findRecovery, restore
  }
}
