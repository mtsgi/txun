<script setup lang="ts">
import { dirnameFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'

const props = defineProps<{ windowId: string }>()

const { t } = useI18n()
const { notify } = useDesktopNotification()
const fileSystem = useFileSystem()
const dialogs = useWindowDialog(props.windowId)
const fileDialog = useFileDialog(props.windowId)
const textExtensions = ['md', 'txt', 'json', 'js', 'ts', 'html', 'css', 'scss']
const textFormat = () => ({ id: 'text', label: t('apps.textEditor.name'), extensions: textExtensions, defaultExtension: 'md' })
const store = useDesktopStore()
const startsWithIntent = useIntentStore().hasPending(props.windowId)
const win = computed(() => store.getWindowById(props.windowId))

interface Tab {
  id: string
  filename: string
  path: string | null
  content: string
  isDirty: boolean
  mountId: string | null
}

const tabs = ref<Tab[]>([])
const activeTabId = ref<string | null>(null)

const activeTab = computed(() => tabs.value.find(tab => tab.id === activeTabId.value) || null)

const isSaving = ref(false)
const localError = ref<string | null>(null)
const containerRef = ref<HTMLElement | null>(null)
const containerWidth = ref(960)

const isCompact = computed(() => containerWidth.value < 860)

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return t('apps.textEditor.errorGeneric')
}

function formatEntryName(path: string): string {
  const segments = path.split('/').filter(Boolean)
  return segments.at(-1) ?? 'untitled.md'
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return Math.random().toString(36).substring(2, 15) + Date.now().toString(36)
}

function createNewDocument(): void {
  const newTab: Tab = {
    id: generateId(),
    filename: 'untitled.md',
    path: null,
    content: '',
    isDirty: false,
    mountId: null
  }
  tabs.value.push(newTab)
  activeTabId.value = newTab.id
}

async function openPath(path: string, selectedMountId?: string, signal?: AbortSignal): Promise<void> {
  const mountId = selectedMountId ?? fileSystem.defaultMountId
  if (!mountId) return

  // Check if file is already open
  const existingTab = tabs.value.find(t => t.path === path && t.mountId === mountId)
  if (existingTab) {
    activeTabId.value = existingTab.id
    return
  }

  localError.value = null
  try {
    const text = await fileSystem.readTextFile({ path, mountId })
    if (signal?.aborted || !win.value) return
    const alreadyOpen = tabs.value.find(tab => tab.path === path && tab.mountId === mountId)
    if (alreadyOpen) {
      activeTabId.value = alreadyOpen.id
      return
    }
    const name = formatEntryName(path)

    // Overwrite active tab if it's an unmodified "untitled.md"
    const current = activeTab.value
    if (!signal && current && current.path === null && current.filename === 'untitled.md' && !current.isDirty && current.content === '') {
      current.path = path
      current.mountId = mountId
      current.filename = name
      current.content = text
      current.isDirty = false
    } else {
      const newTab: Tab = {
        id: generateId(),
        filename: name,
        path: path,
        content: text,
        isDirty: false,
        mountId: mountId
      }
      tabs.value.push(newTab)
      activeTabId.value = newTab.id
    }
  } catch (error) {
    localError.value = toErrorMessage(error)
  }
}

async function triggerOpenFile(): Promise<void> {
  const picked = await fileDialog.openFiles({
    title: t('core.desktop.fileDialog.openFiles'),
    formats: [textFormat()]
  })
  for (const item of picked ?? []) await openPath(item.path, item.mountId)
}

async function saveFile(): Promise<void> {
  if (!activeTab.value || isSaving.value) return
  const tab = activeTab.value
  let targetPath = tab.path
  let mountId = tab.mountId
  let overwrite = !!tab.path

  if (!targetPath) {
    const res = await fileDialog.saveFile({
      title: t('apps.textEditor.save'),
      suggestedName: tab.filename,
      formats: [textFormat()]
    })
    if (!res) return
    targetPath = res.file.path
    mountId = res.file.mountId
    overwrite = res.overwrite
  }

  if (!mountId) return

  isSaving.value = true
  localError.value = null
  try {
    const content = tab.content
    await fileSystem.writeTextFile({ mountId, path: targetPath }, content, { overwrite })
    tab.path = targetPath
    tab.mountId = mountId
    tab.filename = formatEntryName(targetPath)
    tab.isDirty = tab.content !== content
    notify(t('apps.textEditor.saved', { name: tab.filename }), { type: 'success' })
  } catch (error) {
    localError.value = toErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

async function saveFileAs(): Promise<void> {
  if (!activeTab.value || isSaving.value) return
  const tab = activeTab.value
  const res = await fileDialog.saveFile({
    title: t('apps.textEditor.save'),
    suggestedName: tab.filename,
    initialDirectory: tab.path && tab.mountId
      ? { mountId: tab.mountId, path: dirnameFsPath(tab.path) }
      : undefined,
    formats: [textFormat()]
  })
  if (!res) return

  isSaving.value = true
  localError.value = null
  try {
    const content = tab.content
    await fileSystem.writeTextFile(res.file, content, { overwrite: res.overwrite })
    tab.path = res.file.path
    tab.mountId = res.file.mountId
    tab.filename = formatEntryName(res.file.path)
    tab.isDirty = tab.content !== content
    notify(t('apps.textEditor.saved', { name: tab.filename }), { type: 'success' })
  } catch (error) {
    localError.value = toErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

async function closeTab(tabId: string): Promise<void> {
  const tab = tabs.value.find(item => item.id === tabId)
  if (!tab) return
  if (tab.isDirty && !await dialogs.confirm({
    title: t('apps.textEditor.discardChanges'),
    description: t('apps.textEditor.discardConfirm', { name: tab.filename }),
    confirmLabel: t('apps.textEditor.discardChanges'),
    destructive: true
  })) return

  const index = tabs.value.findIndex(item => item.id === tabId)
  if (index === -1) return
  tabs.value.splice(index, 1)
  if (activeTabId.value === tabId) {
    activeTabId.value = tabs.value[Math.min(index, tabs.value.length - 1)]?.id ?? null
  }
}

function onContentInput(value: string): void {
  if (activeTab.value) {
    activeTab.value.content = value
    activeTab.value.isDirty = true
  }
}

watch(() => win.value?.args, async (args) => {
  const newPath = args?.path
  const mountId = typeof args?.mountId === 'string' ? args.mountId : undefined
  if (typeof newPath === 'string') {
    await openPath(newPath, mountId)
  }
})

onMounted(async () => {
  if (containerRef.value) {
    containerWidth.value = containerRef.value.clientWidth
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) containerWidth.value = entry.contentRect.width
    })
    ro.observe(containerRef.value)
    onUnmounted(() => ro.disconnect())
  }

  await fileSystem.restoreMounts()

  if (typeof win.value?.args?.path === 'string') {
    await openPath(win.value.args.path, typeof win.value.args.mountId === 'string' ? win.value.args.mountId : undefined)
  } else if (typeof win.value?.args?.content === 'string') {
    const filename = typeof win.value?.args?.filename === 'string' ? win.value.args.filename : 'untitled.txt'
    const newTab: Tab = {
      id: generateId(),
      filename,
      path: null,
      content: win.value.args.content,
      isDirty: false,
      mountId: null
    }
    tabs.value.push(newTab)
    activeTabId.value = newTab.id
  } else if (!startsWithIntent && !tabs.value.length) {
    createNewDocument()
  }
})

useAppIntent(props.windowId, async ({ items }, signal) => {
  for (const item of items) {
    signal.throwIfAborted()
    if (item.kind === 'file') await openPath(item.ref.path, item.ref.mountId, signal)
    if (item.kind === 'text') {
      const tab = { id: generateId(), filename: 'untitled.txt', path: null, content: item.text, isDirty: true, mountId: null }
      tabs.value.push(tab)
      activeTabId.value = tab.id
    }
  }
})
</script>

<template>
  <div
    ref="containerRef"
    class="text-editor"
  >
    <div class="toolbar">
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-lucide-folder-open"
        :label="isCompact ? undefined : $t('apps.fileManager.open')"
        @click="triggerOpenFile"
      />
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-lucide-file-plus"
        :label="isCompact ? undefined : $t('apps.textEditor.new')"
        :aria-label="$t('apps.textEditor.new')"
        @click="createNewDocument"
      />
      <UButton
        size="xs"
        variant="ghost"
        icon="i-lucide-save"
        :label="$t('apps.textEditor.save')"
        :loading="isSaving"
        :disabled="!activeTab"
        @click="saveFile"
      />
      <UButton
        size="xs"
        variant="ghost"
        icon="i-lucide-save-all"
        :label="isCompact ? undefined : $t('apps.fileManager.copy')"
        :loading="isSaving"
        :disabled="!activeTab"
        @click="saveFileAs"
      />
    </div>

    <UAlert
      v-if="localError"
      icon="i-lucide-triangle-alert"
      color="error"
      variant="soft"
      :description="localError"
      class="state-alert"
    />

    <div class="body">
      <div class="editor-wrap">
        <!-- Tab Bar -->
        <div
          v-if="tabs.length > 0"
          class="tab-bar"
        >
          <div
            v-for="tab in tabs"
            :key="tab.id"
            class="tab-item"
            :class="{ active: tab.id === activeTabId }"
            @click="activeTabId = tab.id"
          >
            <span
              class="tab-title"
              :title="tab.path || $t('apps.textEditor.unsaved')"
            >
              {{ tab.filename }}
              <span
                v-if="tab.isDirty"
                class="tab-dirty"
              >*</span>
            </span>
            <button
              class="tab-close-btn"
              :aria-label="$t('apps.fileManager.closeTab')"
              @click.stop="closeTab(tab.id)"
            >
              <UIcon
                name="i-lucide-x"
                class="close-icon"
              />
            </button>
          </div>
        </div>

        <!-- Editor Container -->
        <div
          v-if="activeTab"
          class="editor-container"
        >
          <div class="editor-path-bar">
            <span>{{ activeTab.path ?? $t('apps.textEditor.unsaved') }}</span>
          </div>
          <textarea
            :value="activeTab.content"
            class="editor-textarea"
            :placeholder="$t('apps.textEditor.placeholder')"
            @input="onContentInput(($event.target as HTMLTextAreaElement).value)"
          />
        </div>

        <!-- Empty Placeholder -->
        <div
          v-else
          class="empty-placeholder"
        >
          <div class="placeholder-content">
            <UIcon
              name="i-lucide-file-text"
              class="placeholder-icon"
            />
            <p class="placeholder-text">
              {{ $t('apps.textEditor.noTabsOpen') }}
            </p>
            <UButton
              color="neutral"
              variant="solid"
              icon="i-lucide-file-plus"
              :label="$t('apps.textEditor.createFirstTab')"
              @click="createNewDocument"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.text-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  position: relative;

  .toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.375rem 0.75rem;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-bg-elevated);
    flex-shrink: 0;
  }

  .state-alert {
    margin: 0.5rem;
  }

  .body {
    flex: 1 1 0%;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }

  .editor-wrap {
    flex: 1 1 0%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--ui-bg);
  }

  .tab-bar {
    display: flex;
    align-items: center;
    background: var(--ui-bg-elevated);
    border-bottom: 1px solid var(--ui-border);
    overflow-x: auto;
    scrollbar-width: none;
    &::-webkit-scrollbar {
      display: none;
    }
    flex-shrink: 0;

    .tab-item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 1rem;
      border-right: 1px solid var(--ui-border);
      cursor: pointer;
      user-select: none;
      transition: background-color 0.15s ease, color 0.15s ease;
      background: var(--ui-bg-elevated);
      color: var(--ui-text-muted);
      position: relative;
      max-width: 12rem;

      &:hover {
        background: var(--ui-bg);
        color: var(--ui-text);

        .tab-close-btn {
          opacity: 1;
        }
      }

      &.active {
        background: var(--ui-bg);
        color: var(--ui-text);
        font-weight: 500;

        &::after {
          content: '';
          position: absolute;
          bottom: -1px;
          left: 0;
          right: 0;
          height: 2px;
          background: var(--ui-primary);
        }

        .tab-close-btn {
          opacity: 1;
        }
      }

      .tab-title {
        font-size: 0.8125rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        display: flex;
        align-items: center;
        gap: 0.25rem;
      }

      .tab-dirty {
        color: var(--ui-warning);
        font-weight: bold;
      }

      .tab-close-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        border: none;
        background: transparent;
        color: var(--ui-text-muted);
        padding: 0.125rem;
        border-radius: 50%;
        cursor: pointer;
        opacity: 0.4;
        transition: opacity 0.15s ease, background-color 0.15s ease, color 0.15s ease;

        &:hover {
          background: var(--ui-bg-elevated);
          color: var(--ui-error);
          opacity: 1;
        }

        .close-icon {
          width: 0.75rem;
          height: 0.75rem;
        }
      }
    }
  }

  .editor-container {
    flex: 1 1 0%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--ui-bg);
  }

  .editor-path-bar {
    padding: 0.375rem 1rem;
    background: var(--ui-bg-elevated);
    border-bottom: 1px solid var(--ui-border);
    color: var(--ui-text-muted);
    font-size: 0.75rem;
    flex-shrink: 0;

    span {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .editor-textarea {
    flex: 1 1 0%;
    min-height: 0;
    width: 100%;
    border: none;
    resize: none;
    outline: none;
    padding: 1.5rem;
    font-family: 'Fira Code', 'Courier New', Courier, monospace;
    font-size: 0.9375rem;
    line-height: 1.6;
    background: var(--ui-bg);
    color: var(--ui-text);
    box-sizing: border-box;

    &::placeholder {
      color: var(--ui-text-muted);
      opacity: 0.6;
    }
  }

  .empty-placeholder {
    flex: 1 1 0%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--ui-bg);
    color: var(--ui-text-muted);

    .placeholder-content {
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      max-width: 20rem;
      padding: 2rem;

      .placeholder-icon {
        width: 3.5rem;
        height: 3.5rem;
        opacity: 0.4;
        color: var(--ui-primary);
      }

      .placeholder-text {
        font-size: 0.875rem;
        margin: 0;
        opacity: 0.8;
      }
    }
  }
}
</style>
