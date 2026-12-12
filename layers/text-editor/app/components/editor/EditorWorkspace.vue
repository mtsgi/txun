<script setup lang="ts">
import type { Component } from 'vue'
import type { DropdownMenuItem } from '@nuxt/ui'
import IsolatedHtmlPreview from '#layers/txunos-core/app/components/IsolatedHtmlPreview.vue'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useWindowDialogStore } from '#layers/txunos-core/app/stores/window-dialog'
import { useWindowCloseGuard } from '#layers/txunos-core/app/composables/useWindowCloseGuard'
import { useWindowDialog } from '#layers/txunos-core/app/composables/useWindowDialog'
import { useFileDialog } from '#layers/txunos-core/app/composables/useFileDialog'
import { detectLanguage, formats } from '../../editor/formats'
import type { LanguageId } from '../../editor/formats'
import { encodingLabels, encodings, endings } from '../../editor/encoding'
import { largeFileBytes, useLimitedFeatures } from '../../editor/file-io'
import { useEditorWorkspace } from '../../editor/workspace'
import { mountEditor } from '../../editor/view'
import type { ViewConfig } from '../../editor/view'
import { appKeys, canonicalKey, defaultKeys, editorKeys, isMac, platformKey } from '../../editor/shortcuts'
import type { EditorAction, ShortcutId } from '../../editor/shortcuts'
import { defaultSettings } from '../../editor/settings'

const { windowId } = defineProps<{ windowId: string }>()
const { t, locale } = useI18n()
const tr = (key: string, params: Record<string, string | number> = {}) => t('apps.textEditor.' + key, params)
const desktop = useDesktopStore()
const dialogStore = useWindowDialogStore()
const intentStore = useIntentStore()
const intent = useIntent(windowId)
const dialog = useWindowDialog(windowId)
const workspace = useEditorWorkspace()
const editorWindow = workspace.register(windowId, dialog, useFileDialog(windowId))
const { settings, shortcuts, drafts, storageError } = workspace
const { openApp } = useWindowManager()
const { isOverviewOpen } = useVirtualDesktop()
const { isOpen: launcherOpen } = useLauncher()
const { isOpen: spotlightOpen } = useSpotlight()
const { shortcuts: osShortcuts, formatShortcutKeys, toDefineShortcutKey, stringifyKeyEvent } = useShortcuts()
const markdownPreview = shallowRef<Component>()
const markdownFailed = ref(false)
let loadingMarkdown = false

const root = ref<HTMLElement>()
const host = ref<HTMLElement>()
const editor = shallowRef<ReturnType<typeof mountEditor>>()
editorWindow.captureView = () => editor.value?.capture()
const width = ref(700)
const position = reactive({ line: 1, column: 1 })
const recoveryOffer = ref(false)
const settingsOpen = ref(false)
const settingsTab = ref<'editor' | 'shortcuts'>('editor')
const recording = ref<ShortcutId>()
const shortcutError = ref('')
const languageError = ref(false)
const htmlScripts = ref(false)
const htmlSnapshot = ref('')
const htmlManual = ref(false)
const htmlRevision = ref(0)
const previewText = ref('')
const mobilePanel = ref<'edit' | 'preview'>('edit')
const active = computed(() => editorWindow.tabs.find(tab => tab.id === editorWindow.active))
const activeDocument = computed(() => active.value?.document)
const mac = isMac()
const win = computed(() => desktop.getWindowById(windowId))
const activeLanguage = computed(() => active.value?.preferences.language ?? detectLanguage(activeDocument.value?.name ?? ''))
const compact = computed(() => width.value < 510)
const narrow = computed(() => width.value < 640)
const limited = computed(() => {
  const doc = activeDocument.value
  if (!doc) return false
  const size = Math.max(doc.size, doc.state.doc.length)
  if (size >= largeFileBytes) return true
  for (const line of doc.state.doc.iterLines()) {
    if (useLimitedFeatures(size, line.length)) return true
  }
  return false
})
const canPreview = computed(() => !limited.value && ['markdown', 'html'].includes(activeLanguage.value))
const previewMode = computed(() => canPreview.value ? active.value?.preferences.preview ?? 'edit' : 'edit')
const showEditor = computed(() => !!active.value && (previewMode.value === 'edit'
  || (previewMode.value === 'split' && (!narrow.value || mobilePanel.value === 'edit'))))
const showPreview = computed(() => canPreview.value && (previewMode.value === 'preview'
  || (previewMode.value === 'split' && (!narrow.value || mobilePanel.value === 'preview'))))

async function loadMarkdown() {
  if (markdownPreview.value || loadingMarkdown) return
  loadingMarkdown = true
  markdownFailed.value = false
  try {
    markdownPreview.value = (await import('./MarkdownPreview.vue')).default
  } catch {
    markdownFailed.value = true
  } finally {
    loadingMarkdown = false
  }
}
watch([showPreview, activeLanguage], ([show, language]) => {
  if (show && language === 'markdown') void loadMarkdown()
})

const effective = computed(() => ({
  ...settings,
  tabWidth: active.value?.preferences.tabWidth ?? settings.tabWidth,
  indentation: active.value?.preferences.indentation ?? settings.indentation,
  wrap: active.value?.preferences.wrap ?? settings.wrap
}))
const visible = computed(() => !!win.value && !win.value.isMinimized && win.value.virtualDesktopId === desktop.activeVirtualDesktopId)
const shortcutAllowed = () => visible.value && desktop.topWindow?.id === windowId
  && !dialogStore.activeFor() && !dialogStore.activeFor(windowId) && !intentStore.activeChoice
  && !settingsOpen.value && !isOverviewOpen.value && !launcherOpen.value && !spotlightOpen.value

const osKeys = computed(() => new Set([
  ...Object.values(osShortcuts.value),
  'Ctrl+Shift+Tab', 'Ctrl+' + String.fromCharCode(96), 'Meta+ArrowUp', 'Meta+Ctrl+ArrowLeft', 'Meta+Ctrl+ArrowRight',
  'Ctrl+Shift+v', 'Meta+v', ...Array.from({ length: 9 }, (_, index) => 'Alt+' + (index + 1))
].map(key => canonicalKey(mac || key.includes('Ctrl+') ? key : key.replace('Meta+', 'Ctrl+')))))

const keys = computed(() => Object.fromEntries(Object.entries(defaultKeys).map(([id, defaultKey]) => [
  id, platformKey(shortcuts[id as ShortcutId] ?? defaultKey, mac)
])) as Record<ShortcutId, string>)
const assigned = computed(() => {
  const present = new Set<string>()
  return Object.fromEntries(Object.entries(keys.value).map(([id, key]) => {
    const normalized = canonicalKey(key)
    if (!key || osKeys.value.has(normalized) || present.has(normalized)) return [id, '']
    present.add(normalized)
    return [id, key]
  })) as Record<ShortcutId, string>
})

const browserKeys = new Set([
  'Mod+n', 'Mod+Shift+n', 'Mod+w', 'Mod+Shift+w', 'Mod+t', 'Mod+Shift+t', 'Mod+Tab', 'Mod+Shift+Tab', 'Mod+l', 'Mod+r', 'F5', 'F11'
].map(key => canonicalKey(platformKey(key, mac))))

function captureShortcut(event: KeyboardEvent) {
  const action = recording.value
  if (!action || event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') {
    recording.value = undefined
    event.preventDefault()
    event.stopPropagation()
    return
  }
  const key = stringifyKeyEvent(event)
  if (!key) return
  event.preventDefault()
  event.stopPropagation()
  const id = canonicalKey(key)
  if (osKeys.value.has(id) || Object.entries(keys.value).some(([other, assigned]) => other !== action && canonicalKey(assigned) === id)) {
    shortcutError.value = tr('shortcutConflict')
    return
  }
  const appKey = Object.hasOwn(appKeys, action)
  if ((!/^(?:(?:Ctrl|Meta|Alt|Shift)\+)*(?:[a-z0-9/.,;'[\]-]|Arrow\w+|Space|Tab|Enter|Backspace|Delete|PageUp|PageDown|Home|End|F\d+)$/i.test(key))
    || (appKey && ((!event.ctrlKey && !event.metaKey && !event.altKey) || (!mac && event.metaKey)))) {
    shortcutError.value = tr('shortcutInvalid')
    return
  }
  shortcuts[action] = key
  recording.value = undefined
  shortcutError.value = browserKeys.has(id) ? tr('browserKeys') : ''
}

function kbds(id: ShortcutId) {
  const key = assigned.value[id]
  if (!key) return []
  return formatShortcutKeys(key).map(part => part === 'Meta' && mac ? 'meta' : part === 'Ctrl' ? 'ctrl' : part === 'Alt' ? 'alt' : part === 'Shift' ? 'shift' : part)
}

function configure(): ViewConfig {
  const translation = locale.value === 'ja'
    ? { 'Find': '検索', 'Replace': '置換', 'next': '次へ', 'previous': '前へ', 'all': 'すべて選択', 'match case': '大文字／小文字を区別', 'regexp': '正規表現', 'by word': '単語全体', 'replace all': 'すべて置換', 'replace': '置換', 'close': '閉じる', 'Go to line': '指定行へ移動', 'go': '移動' }
    : {}
  return {
    settings: effective.value,
    dark: desktop.theme === 'dark',
    limited: limited.value,
    language: activeLanguage.value,
    shortcuts: Object.fromEntries(Object.keys(editorKeys).map(id => [id, assigned.value[id as EditorAction]])),
    phrases: translation as Record<string, string>,
    label: tr('editorLabel')
  }
}

watch([host, () => active.value?.id, activeDocument, locale, visible], ([element, , doc, , isVisible]) => {
  editor.value?.destroy()
  editor.value = undefined
  if (!element || !doc || !active.value || !isVisible) return
  languageError.value = false
  editor.value = mountEditor(element, active.value, configure(), {
    change: workspace.schedule,
    selection(line, column) {
      Object.assign(position, { line, column })
      workspace.schedule()
    },
    shortcutAllowed,
    languageError() { languageError.value = true }
  })
}, { flush: 'post' })

watch([effective, () => desktop.theme, limited, activeLanguage, assigned], () => editor.value?.setConfig(configure()))

watch([activeDocument, activeLanguage], () => {
  htmlScripts.value = false
  htmlManual.value = false
  mobilePanel.value = 'edit'
})

watch(showPreview, (visible) => {
  if (!visible) htmlManual.value = false
})
watch([showPreview, () => activeDocument.value?.revision, activeDocument], (_, __, cleanup) => {
  if (!showPreview.value || !activeDocument.value) return
  const timer = setTimeout(() => {
    previewText.value = activeDocument.value?.state.doc.toString() ?? ''
  }, 125)
  cleanup(() => clearTimeout(timer))
}, { immediate: true })

function htmlRefresh() {
  htmlSnapshot.value = activeDocument.value?.state.doc.toString() ?? ''
  htmlManual.value = true
  htmlRevision.value++
}

function changePreview(mode: 'edit' | 'split' | 'preview') {
  if (!active.value) return
  active.value.preferences.preview = mode
  mobilePanel.value = mode === 'preview' ? 'preview' : 'edit'
  workspace.schedule()
}

function chooseTab(id: string) {
  editor.value?.capture()
  editorWindow.active = id
  workspace.schedule()
}

function cycle(step: number) {
  const index = editorWindow.tabs.findIndex(tab => tab.id === editorWindow.active)
  if (index < 0) return
  const tab = editorWindow.tabs.at((index + step + editorWindow.tabs.length) % editorWindow.tabs.length)
  if (tab) chooseTab(tab.id)
}

function moveTab(step: number) {
  const index = editorWindow.tabs.findIndex(tab => tab.id === editorWindow.active)
  const other = index + step
  const tab = editorWindow.tabs[index]
  if (!tab || other < 0 || other >= editorWindow.tabs.length) return
  editorWindow.tabs.splice(index, 1)
  editorWindow.tabs.splice(other, 0, tab)
  workspace.schedule()
}

const appCommands: Record<keyof typeof appKeys, () => void> = {
  newDocument: () => { workspace.blank(editorWindow) },
  open: () => { void workspace.openFiles(editorWindow) },
  save: () => { if (active.value) void workspace.save(editorWindow, active.value) },
  saveAs: () => { if (active.value) void workspace.save(editorWindow, active.value, 'as') },
  closeTab: () => { if (active.value) void workspace.closeTab(editorWindow, active.value) },
  nextTab: () => cycle(1),
  previousTab: () => cycle(-1),
  togglePreview: () => { if (canPreview.value) changePreview(previewMode.value === 'edit' ? 'split' : 'edit') }
}
defineShortcuts(computed(() => {
  if (!shortcutAllowed()) return {}
  return Object.fromEntries(Object.entries(appCommands).flatMap(([raw, operation]) => {
    const key = assigned.value[raw as keyof typeof appKeys]
    return key
      ? [[toDefineShortcutKey(key), {
          usingInput: true,
          handler(event?: KeyboardEvent) {
            if (shortcutAllowed() && !event?.isComposing && event?.keyCode !== 229 && !editor.value?.composing) operation()
          }
        }]]
      : []
  }))
}))

function interceptComposition(event: KeyboardEvent) {
  if (settingsOpen.value && recording.value) return captureShortcut(event)
  if (!shortcutAllowed() || (!event.isComposing && event.keyCode !== 229 && !editor.value?.composing)) return
  const key = stringifyKeyEvent(event)
  if (key && Object.values(assigned.value).some(item => canonicalKey(item) === canonicalKey(key))) event.stopPropagation()
}

function menu(id: ShortcutId, operation: () => void, disabled = false): DropdownMenuItem {
  return { label: tr(id), kbds: kbds(id), onSelect: operation, disabled }
}
function editMenu(id: EditorAction) {
  return menu(id, () => {
    editor.value?.run(id)
  }, !showEditor.value || (id === 'completion' && limited.value))
}

async function recoveryMenu() {
  if (!await workspace.findRecovery()) return
  const result = await dialog.choose({
    title: tr('restore'),
    choices: drafts.value.map(item => ({
      id: item.id,
      label: new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }).format(item.updated)
        + ' · ' + tr('windows', { count: item.windows.length })
    }))
  })
  const item = drafts.value.find(draft => draft.id === result)
  if (item && await workspace.restore(editorWindow, item)) recoveryOffer.value = false
}

const externalCandidates = computed(() => {
  const ref = activeDocument.value?.file
  if (!ref) return []
  const data = { kind: 'file' as const, ref }
  const matches: DropdownMenuItem[] = []
  const seen = new Set(['text-editor'])
  for (const action of ['view', 'open'] as const) {
    for (const { app, specificity } of intent.resolveCandidates(action, data)) {
      if (!specificity || seen.has(app.id)) continue
      seen.add(app.id)
      matches.push({
        label: t(app.nameKey),
        onSelect: () => {
          void intent.dispatchIntent({ action, items: [data] }, { appId: app.id })
        }
      })
    }
  }
  return matches
})

const groups = computed(() => [
  { label: tr('fileMenu'), items: [
    menu('newDocument', appCommands.newDocument),
    { label: tr('newWindow'), onSelect: () => { openApp('text-editor') } },
    menu('open', appCommands.open),
    { label: tr('openSingle'), onSelect: () => { void workspace.openFiles(editorWindow, true) } },
    menu('save', appCommands.save, !active.value || activeDocument.value?.saving),
    menu('saveAs', appCommands.saveAs, !active.value || activeDocument.value?.saving),
    { label: tr('openInApp'), children: externalCandidates.value, disabled: !externalCandidates.value.length },
    { label: tr('restore'), onSelect: () => { void recoveryMenu() } },
    menu('closeTab', appCommands.closeTab, !active.value),
    { label: tr('closeWindow'), onSelect: () => { void desktop.closeWindow(windowId) } }
  ] },
  { label: tr('editMenu'), items: (['undo', 'redo', 'comment', 'indent', 'unindent', 'moveUp', 'moveDown', 'copyUp', 'copyDown', 'cursorAbove', 'cursorBelow', 'selectNext', 'completion'] as const).map(editMenu) },
  { label: tr('searchMenu'), items: (['search', 'replace', 'gotoLine'] as const).map(editMenu) },
  { label: tr('viewMenu'), items: [
    menu('nextTab', appCommands.nextTab, editorWindow.tabs.length < 2),
    menu('previousTab', appCommands.previousTab, editorWindow.tabs.length < 2),
    { label: tr('moveTabLeft'), onSelect: () => moveTab(-1), disabled: !active.value },
    { label: tr('moveTabRight'), onSelect: () => moveTab(1), disabled: !active.value },
    editMenu('fold'), editMenu('unfold'),
    menu('togglePreview', appCommands.togglePreview, !canPreview.value),
    ...(['edit', 'split', 'preview'] as const).map(mode => ({
      label: tr('mode.' + mode), onSelect: () => changePreview(mode), disabled: !canPreview.value && mode !== 'edit',
      icon: previewMode.value === mode ? 'i-lucide-check' : undefined
    }))
  ] },
  { label: tr('settingsMenu'), items: [
    { label: tr('editorSettings'), onSelect: () => {
      settingsTab.value = 'editor'
      settingsOpen.value = true
    } },
    { label: tr('shortcuts'), onSelect: () => {
      settingsTab.value = 'shortcuts'
      settingsOpen.value = true
    } }
  ] }
])

const languageItems = computed<DropdownMenuItem[]>(() => [
  { label: tr('automatic'), onSelect: () => {
    if (active.value) {
      delete active.value.preferences.language
      workspace.schedule()
    }
  } },
  ...Object.entries(formats).map(([id, format]) => ({
    label: id === 'plain' ? tr('plain') : format.label,
    onSelect: () => {
      if (active.value) {
        active.value.preferences.language = id as LanguageId
        workspace.schedule()
      }
    }
  }))
])
const encodingItems = computed<DropdownMenuItem[]>(() => [
  { label: tr('saveEncoding'), children: encodings.map(id => ({
    label: encodingLabels[id], onSelect: () => {
      activeDocument.value?.setOutput(id)
      workspace.schedule()
    }
  })) },
  { label: tr('reopenEncoding'), disabled: !activeDocument.value?.file, children: encodings.map(id => ({
    label: encodingLabels[id], onSelect: () => { if (activeDocument.value) void workspace.reload(editorWindow, activeDocument.value, id) }
  })) }
])
const endingItems = computed<DropdownMenuItem[]>(() => endings.map(ending => ({
  label: ending, onSelect: () => {
    activeDocument.value?.setOutput(undefined, ending)
    workspace.schedule()
  }
})))
const indentationItems = computed<DropdownMenuItem[]>(() => [
  { label: tr('automatic'), onSelect: () => {
    if (!active.value) return
    delete active.value.preferences.tabWidth
    delete active.value.preferences.indentation
    delete active.value.preferences.wrap
    workspace.schedule()
  } },
  ...(['spaces', 'tabs'] as const).map(indentation => ({
    label: tr(indentation), onSelect: () => {
      if (active.value) {
        active.value.preferences.indentation = indentation
        workspace.schedule()
      }
    }
  })),
  ...[2, 4, 8].map(tabWidth => ({
    label: tr('width', { count: tabWidth }), onSelect: () => {
      if (active.value) {
        active.value.preferences.tabWidth = tabWidth
        workspace.schedule()
      }
    }
  })),
  { label: tr('toggleWrap'), onSelect: () => {
    if (active.value) {
      active.value.preferences.wrap = !effective.value.wrap
      workspace.schedule()
    }
  } }
])
const features = ['lineNumbers', 'wrap', 'autoIndent', 'brackets', 'completion', 'highlighting', 'whitespace'] as const
const fontOptions = computed(() => [
  { label: tr('automatic'), value: 'os' }, { label: tr('monospace'), value: 'mono' },
  { label: 'Sans-serif', value: 'sans' }, { label: 'Serif', value: 'serif' }
])
const fontStyle = computed(() => ({
  '--txun-editor-font': { os: 'inherit', mono: 'ui-monospace, monospace', sans: 'ui-sans-serif, sans-serif', serif: 'ui-serif, serif' }[settings.font] ?? 'inherit',
  '--txun-editor-size': settings.fontSize ? settings.fontSize + 'px' : '1rem'
}))
const status = computed(() => activeDocument.value?.saving ? 'saving' : activeDocument.value?.dirty || !activeDocument.value?.file ? 'unsaved' : 'savedState')
const endingLabel = computed(() => activeDocument.value?.format.marks.size ? tr('mixed') : activeDocument.value?.format.ending)
const languageLabel = computed(() => activeLanguage.value === 'plain' ? tr('plain') : formats[activeLanguage.value].label)

useWindowCloseGuard(windowId, workspace.closeWindow)
const startsWithIntent = intentStore.hasPending(windowId)
useAppIntent(windowId, async ({ items }, signal) => {
  for (const item of items) {
    signal.throwIfAborted()
    if (item.kind === 'file') await workspace.open(editorWindow, item.ref, signal)
    if (item.kind === 'text') workspace.blank(editorWindow, item.text, 'untitled.txt', true)
  }
}, () => workspace.ready)

function fromArgs(args?: Record<string, unknown>) {
  if (typeof args?.path === 'string') {
    void workspace.open(editorWindow, { path: args.path, mountId: typeof args.mountId === 'string' ? args.mountId : defaultMountId })
    return true
  }
  if (typeof args?.content === 'string') {
    workspace.blank(editorWindow, args.content, typeof args.filename === 'string' ? args.filename : 'untitled.txt', !!args.content)
    return true
  }
  return false
}
const defaultMountId = useFileSystem().defaultMountId
let observer: ResizeObserver | undefined
onMounted(async () => {
  if (root.value) {
    width.value = root.value.clientWidth
    observer = new ResizeObserver((entries) => {
      if (entries[0]) width.value = entries[0].contentRect.width
    })
    observer.observe(root.value)
  }
  const args = win.value?.args
  if (args?.editorRestore || startsWithIntent || fromArgs(args)) return
  if (!editorWindow.tabs.length) workspace.blank(editorWindow)
  recoveryOffer.value = await workspace.findRecovery(true)
})
watch(() => win.value?.args, (args) => {
  if (!args?.editorRestore) fromArgs(args)
})
watch(settingsOpen, (open) => {
  if (!open) {
    recording.value = undefined
    shortcutError.value = ''
  }
})
onBeforeUnmount(() => {
  editor.value?.destroy()
  observer?.disconnect()
  workspace.unregister(editorWindow)
})
</script>

<template>
  <div
    ref="root"
    class="editor-workspace"
    :style="fontStyle"
    @keydown.capture="interceptComposition"
  >
    <div class="editor-menu">
      <UDropdownMenu
        v-if="compact"
        :items="groups.map(group => ({ label: group.label, children: group.items }))"
      >
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-menu"
          :label="tr('menu')"
          size="sm"
        />
      </UDropdownMenu>
      <template v-else>
        <UDropdownMenu
          v-for="group in groups"
          :key="group.label"
          :items="group.items"
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            :label="group.label"
          />
        </UDropdownMenu>
      </template>
      <div class="ml-auto flex items-center gap-0.5">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-folder-open"
          :aria-label="tr('open')"
          @click="appCommands.open"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-file-plus"
          :aria-label="tr('newDocument')"
          @click="appCommands.newDocument"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-save"
          :aria-label="tr('save')"
          :disabled="!active"
          :loading="activeDocument?.saving"
          @click="appCommands.save"
        />
        <UButton
          v-if="canPreview"
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-panel-right"
          :aria-label="tr('togglePreview')"
          :aria-pressed="previewMode !== 'edit'"
          @click="appCommands.togglePreview"
        />
      </div>
    </div>

    <div
      v-if="editorWindow.tabs.length"
      class="editor-tabs"
      role="tablist"
      :aria-label="tr('tabs')"
    >
      <div
        v-for="tab in editorWindow.tabs"
        :key="tab.id"
        class="editor-tab"
        :class="{ 'is-active': tab.id === editorWindow.active }"
      >
        <button
          type="button"
          role="tab"
          class="editor-tab-label"
          :title="tab.document.file?.path ?? tab.document.name"
          :aria-selected="tab.id === editorWindow.active"
          @click="chooseTab(tab.id)"
          @keydown.left.prevent="cycle(-1)"
          @keydown.right.prevent="cycle(1)"
        >
          {{ tab.document.name }}
          <span
            v-if="tab.document.dirty"
            class="editor-tab-dot"
            :aria-label="tr('unsaved')"
          />
        </button>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-x"
          :aria-label="tr('closeNamed', { name: tab.document.name })"
          @click="workspace.closeTab(editorWindow, tab)"
        />
      </div>
    </div>

    <div
      v-if="recoveryOffer && drafts.length"
      class="editor-notice"
      role="status"
    >
      <UIcon name="i-lucide-history" />
      <span>{{ tr('restoreMessage') }}</span>
      <UButton
        size="xs"
        :label="tr('restore')"
        @click="drafts.length === 1 ? workspace.restore(editorWindow, drafts[0]!).then(ok => { if (ok) recoveryOffer = false }) : recoveryMenu()"
      />
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        :label="tr('startNew')"
        @click="recoveryOffer = false"
      />
    </div>
    <div
      v-if="editorWindow.message || languageError || storageError || limited"
      class="editor-notice"
      role="status"
    >
      <UIcon name="i-lucide-triangle-alert" />
      <span>{{ editorWindow.message || (storageError ? tr('recoveryFailed') : languageError ? tr('languageUnavailable') : tr('limited')) }}</span>
      <UButton
        v-if="languageError"
        :label="tr('retry')"
        size="xs"
        @click="languageError = false; editor?.setConfig(configure())"
      />
      <UButton
        v-if="editorWindow.message"
        :label="tr('dismiss')"
        variant="ghost"
        size="xs"
        @click="editorWindow.message = ''"
      />
    </div>
    <div
      v-if="editorWindow.progress"
      class="editor-notice"
      role="status"
    >
      <span>{{ tr('loading') }}</span>
      <UProgress
        class="min-w-10 flex-1"
        size="sm"
        :model-value="editorWindow.progress.bytes"
        :max="Math.max(1, editorWindow.progress.total)"
      />
      <UButton
        color="neutral"
        size="xs"
        variant="ghost"
        :label="tr('cancel')"
        @click="editorWindow.progress.cancel"
      />
    </div>
    <div
      v-if="activeDocument?.conflict"
      class="editor-notice"
      role="status"
    >
      <span>{{ tr('conflicts.' + activeDocument.conflict.kind) }}</span>
      <UButton
        size="xs"
        variant="soft"
        :label="tr('reload')"
        @click="workspace.reload(editorWindow, activeDocument)"
      />
      <UButton
        v-if="activeDocument.conflict.target"
        size="xs"
        variant="soft"
        :label="tr('openMoved')"
        @click="workspace.open(editorWindow, activeDocument.conflict.target)"
      />
      <UButton
        v-if="active"
        size="xs"
        variant="soft"
        :label="tr('overwrite')"
        @click="workspace.save(editorWindow, active, 'overwrite')"
      />
      <UButton
        size="xs"
        variant="soft"
        :label="tr('saveAs')"
        @click="appCommands.saveAs"
      />
    </div>
    <div
      v-if="narrow && previewMode !== 'edit'"
      class="editor-notice"
    >
      <UButton
        size="xs"
        color="neutral"
        :variant="showEditor ? 'soft' : 'ghost'"
        :label="tr('mode.edit')"
        @click="previewMode === 'preview' ? changePreview('split') : mobilePanel = 'edit'"
      />
      <UButton
        size="xs"
        color="neutral"
        :variant="showPreview ? 'soft' : 'ghost'"
        :label="tr('mode.preview')"
        @click="mobilePanel = 'preview'"
      />
    </div>

    <div
      v-if="active"
      class="editor-content"
      :class="{ split: showEditor && showPreview }"
      role="tabpanel"
    >
      <div
        v-if="showEditor"
        ref="host"
        class="editor-host"
      />
      <div
        v-if="showPreview"
        class="editor-preview"
      >
        <template v-if="activeLanguage === 'markdown'">
          <component
            :is="markdownPreview"
            v-if="markdownPreview"
            :source="previewText"
            :file="activeDocument?.file"
            :window-id="windowId"
          />
          <div
            v-else
            class="editor-notice"
            role="status"
          >
            {{ tr(markdownFailed ? 'previewUnavailable' : 'loading') }}
            <UButton
              v-if="markdownFailed"
              size="xs"
              :label="tr('retry')"
              @click="loadMarkdown"
            />
          </div>
        </template>
        <template v-else>
          <div class="editor-notice">
            <USwitch
              v-model="htmlScripts"
              size="sm"
              :label="tr('enableScripts')"
              @update:model-value="htmlManual = false"
            />
            <UButton
              v-if="htmlScripts"
              size="xs"
              color="neutral"
              variant="soft"
              :label="tr('refreshPreview')"
              @click="htmlRefresh"
            />
          </div>
          <IsolatedHtmlPreview
            v-if="!htmlScripts || htmlManual"
            :html="htmlScripts ? htmlSnapshot : previewText"
            :allow-scripts="htmlScripts"
            :title="tr('htmlPreview')"
            :revision="htmlRevision"
            class="editor-preview-frame"
          />
        </template>
      </div>
    </div>
    <div
      v-else
      class="editor-empty"
    >
      <p>{{ tr('noTabsOpen') }}</p>
      <UButton
        size="sm"
        icon="i-lucide-file-plus"
        :label="tr('newDocument')"
        @click="appCommands.newDocument"
      />
    </div>

    <div
      v-if="activeDocument"
      class="editor-status"
    >
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        :label="tr('lineColumn', position)"
        :disabled="!showEditor"
        @click="editor?.run('gotoLine')"
      />
      <UDropdownMenu :items="languageItems">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="tr('language')"
          :label="languageLabel"
        />
      </UDropdownMenu>
      <UDropdownMenu :items="encodingItems">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="tr('encoding')"
          :label="encodingLabels[activeDocument.format.encoding]"
        />
      </UDropdownMenu>
      <UDropdownMenu :items="endingItems">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="tr('lineEnding')"
          :label="endingLabel"
        />
      </UDropdownMenu>
      <UDropdownMenu :items="indentationItems">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="tr('indentation')"
          :label="tr(effective.indentation) + ': ' + effective.tabWidth"
        />
      </UDropdownMenu>
      <span
        class="editor-save-state"
        role="status"
      >{{ tr(status) }}</span>
    </div>

    <UModal
      v-model:open="settingsOpen"
      :title="tr('settingsMenu')"
      :description="tr('settingsDescription')"
      scrollable
    >
      <template #body>
        <div
          class="space-y-3"
          @keydown.capture="captureShortcut"
        >
          <div class="flex gap-2">
            <UButton
              variant="soft"
              :color="settingsTab === 'editor' ? 'primary' : 'neutral'"
              :label="tr('editorSettings')"
              @click="settingsTab = 'editor'"
            />
            <UButton
              variant="soft"
              :color="settingsTab === 'shortcuts' ? 'primary' : 'neutral'"
              :label="tr('shortcuts')"
              @click="settingsTab = 'shortcuts'"
            />
          </div>
          <template v-if="settingsTab === 'editor'">
            <UFormField :label="tr('font')">
              <USelect
                v-model="settings.font"
                :items="fontOptions"
              />
            </UFormField>
            <UFormField :label="tr('fontSize')">
              <USelect
                v-model="settings.fontSize"
                :items="[{ label: tr('automatic'), value: 0 }, ...[11, 12, 14, 16, 18, 20, 24].map(value => ({ label: value + ' px', value }))]"
              />
            </UFormField>
            <UFormField :label="tr('indentation')">
              <USelect
                v-model="settings.indentation"
                :items="[{ label: tr('spaces'), value: 'spaces' }, { label: tr('tabs'), value: 'tabs' }]"
              />
              <USelect
                v-model="settings.tabWidth"
                class="ms-2"
                :items="[2, 4, 8]"
              />
            </UFormField>
            <USwitch
              v-for="feature in features"
              :key="feature"
              v-model="settings[feature]"
              :label="tr('feature.' + feature)"
            />
            <UButton
              color="neutral"
              variant="soft"
              :label="tr('reset')"
              @click="Object.assign(settings, defaultSettings)"
            />
          </template>
          <template v-else>
            <p class="text-sm text-muted">
              {{ tr('browserKeys') }}
            </p>
            <UAlert
              v-if="shortcutError"
              color="warning"
              :description="shortcutError"
            />
            <div
              v-for="id in (Object.keys(defaultKeys) as ShortcutId[])"
              :key="id"
              class="flex min-w-0 flex-wrap items-center gap-2"
            >
              <span class="flex-1 text-sm">{{ tr(id) }}</span>
              <UKbd
                v-for="(key, i) in kbds(id)"
                :key="i"
                :value="key"
              />
              <UButton
                size="xs"
                color="neutral"
                :variant="recording === id ? 'solid' : 'soft'"
                :label="tr(recording === id ? 'pressKeys' : 'change')"
                @click="recording = id; shortcutError = ''"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :disabled="!shortcuts[id]"
                :label="tr('reset')"
                @click="delete shortcuts[id]"
              />
            </div>
            <UButton
              color="neutral"
              variant="soft"
              :label="tr('resetAll')"
              @click="Object.keys(shortcuts).forEach(key => delete shortcuts[key as ShortcutId])"
            />
          </template>
        </div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.editor-workspace {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--ui-bg);
  color: var(--ui-text);
  overflow: hidden;
}
.editor-menu, .editor-tabs, .editor-status, .editor-notice {
  display: flex;
  align-items: center;
  gap: .125rem;
  flex-shrink: 0;
  background: var(--ui-bg-elevated);
  border-bottom: 1px solid var(--ui-border);
}
.editor-menu, .editor-status, .editor-notice { padding: .2rem .35rem; }
.editor-notice { flex-wrap: wrap; gap: .5rem; font-size: .8rem; }
.editor-notice span { min-width: 0; overflow-wrap: anywhere; }
.editor-tabs, .editor-status { overflow-x: auto; scrollbar-width: thin; white-space: nowrap; }
.editor-tab { display: flex; align-items: center; max-width: 15rem; flex: 0 0 auto; border-inline-end: 1px solid var(--ui-border); }
.editor-tab.is-active { background: var(--ui-bg); box-shadow: inset 0 -2px var(--ui-primary); }
.editor-tab-label { padding: .35rem .5rem; max-width: 12rem; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.editor-tab-dot { display: inline-block; width: .43rem; height: .43rem; border-radius: 50%; background: var(--ui-warning); vertical-align: middle; margin-inline-start: .25rem; }
.editor-content, .editor-empty { flex: 1; min-height: 0; min-width: 0; }
.editor-content { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.editor-content.split { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.editor-host, .editor-preview { min-width: 0; min-height: 0; overflow: hidden; }
.editor-preview { display: flex; flex-direction: column; border-inline-start: 1px solid var(--ui-border); }
.editor-preview-frame { border: 0; width: 100%; flex: 1; background: #fff; }
.editor-empty { display: grid; gap: .5rem; place-content: center; color: var(--ui-text-muted); text-align: center; }
.editor-status { border-top: 1px solid var(--ui-border); border-bottom: 0; font-size: .72rem; }
.editor-save-state { margin-inline-start: auto; padding-inline: .3rem; }
@media (pointer: coarse) {
  .editor-tab-label, .editor-menu :deep(button), .editor-status :deep(button) { min-height: 32px; }
}
</style>
