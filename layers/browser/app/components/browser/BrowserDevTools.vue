<script setup lang="ts">
import { formatFileSize } from '#layers/txunos-core/app/utils/file-browser'
import type { BrowserTab } from '../../types/browser'
import type { DevToolsDevicePreset } from '../../types/site'
import { useBrowserStore } from '../../stores/browser'
import { makeLocalSiteId } from '../../utils/address'

const props = defineProps<{
  windowId: string
  tab: BrowserTab
  deviceWidth: number | null
  deviceHeight: number | null
}>()

const emit = defineEmits<{
  'close': []
  'update:deviceWidth': [value: number | null]
  'update:deviceHeight': [value: number | null]
}>()

const { t, locale } = useI18n()
const browser = useBrowserStore()
const desktop = useDesktopStore()
const dialog = useWindowDialog(props.windowId)

type DevTab = 'console' | 'network' | 'application' | 'device'
const activePanel = ref<DevTab>('console')
const consoleFilter = ref('')
const consoleLevel = ref<'all' | 'log' | 'warn' | 'error'>('all')
const networkFilter = ref('')
const panelHeight = ref(240)
const isResizing = ref(false)

const isLocal = computed(() => props.tab.kind === 'local' && Boolean(props.tab.localRoot))
const siteId = computed(() =>
  props.tab.kind === 'local' && props.tab.localRoot
    ? makeLocalSiteId(props.tab.localRoot.mountId, props.tab.localRoot.path)
    : null
)

const consoleEntries = computed(() => {
  const list = browser.devToolsConsole[props.tab.id] ?? []
  const q = consoleFilter.value.trim().toLowerCase()
  return list.filter((entry) => {
    if (consoleLevel.value !== 'all') {
      if (consoleLevel.value === 'log' && entry.level !== 'log' && entry.level !== 'info' && entry.level !== 'debug') return false
      if (consoleLevel.value === 'warn' && entry.level !== 'warn') return false
      if (consoleLevel.value === 'error' && entry.level !== 'error') return false
    }
    return !q || entry.text.toLowerCase().includes(q)
  })
})

const networkEntries = computed(() => {
  const list = browser.devToolsNetwork[props.tab.id] ?? []
  const q = networkFilter.value.trim().toLowerCase()
  return q ? list.filter(e => e.url.toLowerCase().includes(q) || String(e.status).includes(q)) : list
})

const storageRows = ref<Array<[string, string]>>([])
const storageBytes = ref(0)
const summaries = computed(() => siteId.value ? browser.getPermissionSummaries(siteId.value) : [])

async function refreshApplication(): Promise<void> {
  if (!siteId.value) {
    storageRows.value = []
    storageBytes.value = 0
    return
  }
  const [rows, bytes] = await Promise.all([
    browser.readSiteStorageEntries(siteId.value).catch(() => []),
    browser.measureSiteStorage(siteId.value).catch(() => 0)
  ])
  storageRows.value = rows
  storageBytes.value = bytes
}

watch([activePanel, siteId], () => {
  if (activePanel.value === 'application') void refreshApplication()
}, { immediate: true })

async function removeStorageKey(key: string): Promise<void> {
  if (!siteId.value) return
  await browser.deleteSiteStorageItem(siteId.value, key)
  await refreshApplication()
}

async function clearAllSiteStorage(): Promise<void> {
  if (!siteId.value) return
  const ok = await dialog.confirm({
    title: t('apps.browser.clearSiteData'),
    description: t('apps.browser.clearSiteDataConfirm'),
    destructive: true
  })
  if (!ok) return
  if (await browser.clearSiteData(desktop, siteId.value)) {
    await refreshApplication()
  }
}

const devicePresets: DevToolsDevicePreset[] = [
  { id: 'full', label: 'Full', width: null, height: null },
  { id: 'mobile', label: 'Mobile (375×667)', width: 375, height: 667 },
  { id: 'tablet', label: 'Tablet (768×1024)', width: 768, height: 1024 },
  { id: 'desktop', label: 'Desktop (1280×720)', width: 1280, height: 720 }
]

const customWidth = computed({
  get: () => props.deviceWidth ?? 0,
  set: (v: number) => emit('update:deviceWidth', v > 0 ? Math.max(240, Math.min(2560, v)) : null)
})

const customHeight = computed({
  get: () => props.deviceHeight ?? 0,
  set: (v: number) => emit('update:deviceHeight', v > 0 ? Math.max(200, Math.min(2000, v)) : null)
})

function startResize(e: PointerEvent): void {
  isResizing.value = true
  const startY = e.clientY
  const startH = panelHeight.value
  const onMove = (ev: PointerEvent) => {
    const dy = startY - ev.clientY
    panelHeight.value = Math.max(140, Math.min(540, startH + dy))
  }
  const onUp = () => {
    isResizing.value = false
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

function localized(map?: Partial<Record<'en' | 'ja', string>>): string {
  if (!map) return ''
  return locale.value === 'ja' ? (map.ja ?? map.en ?? '') : (map.en ?? map.ja ?? '')
}
</script>

<template>
  <div
    class="devtools-panel"
    :style="{ '--devtools-height': `${panelHeight}px` }"
  >
    <div
      class="resize-bar"
      role="separator"
      aria-orientation="horizontal"
      @pointerdown.prevent="startResize"
    />

    <div class="devtools-header">
      <div class="devtools-tabs">
        <UButton
          v-for="key in (['console', 'network', 'application', 'device'] as const)"
          :key="key"
          size="xs"
          :variant="activePanel === key ? 'soft' : 'ghost'"
          :color="activePanel === key ? 'primary' : 'neutral'"
          :label="t(`apps.browser.devtools${key.charAt(0).toUpperCase() + key.slice(1)}`)"
          @click="activePanel = key"
        />
      </div>
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-lucide-x"
        :aria-label="t('core.desktop.window.close')"
        @click="emit('close')"
      />
    </div>

    <!-- 外部 Web タブは内部非アクセス（Q11） -->
    <div
      v-if="!isLocal"
      class="devtools-disabled"
    >
      <UIcon
        name="i-lucide-shield"
        class="size-5 text-muted"
      />
      <span>{{ t('apps.browser.devtoolsExternalDisabled') }}</span>
    </div>

    <!-- Console -->
    <div
      v-else-if="activePanel === 'console'"
      class="devtools-body"
    >
      <div class="devtools-toolbar">
        <UInput
          v-model="consoleFilter"
          size="xs"
          icon="i-lucide-search"
          :placeholder="t('apps.browser.devtoolsSearch')"
          class="flex-1"
        />
        <div class="flex gap-1">
          <UButton
            v-for="lvl in (['all', 'log', 'warn', 'error'] as const)"
            :key="lvl"
            size="xs"
            :variant="consoleLevel === lvl ? 'soft' : 'ghost'"
            :color="lvl === 'error' ? 'error' : lvl === 'warn' ? 'warning' : 'neutral'"
            :label="lvl.toUpperCase()"
            @click="consoleLevel = lvl"
          />
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-trash-2"
            :aria-label="t('apps.browser.devtoolsClear')"
            @click="browser.clearDevToolsForTab(tab.id, 'console')"
          />
        </div>
      </div>
      <div class="devtools-list font-mono">
        <div
          v-for="entry in consoleEntries"
          :key="entry.id"
          :class="['log-row', `log-${entry.level}`]"
        >
          <span class="log-level">{{ entry.level.toUpperCase() }}</span>
          <span class="log-text">{{ entry.text }}</span>
        </div>
        <p
          v-if="consoleEntries.length === 0"
          class="empty-note"
        >
          {{ t('apps.browser.devtoolsNoLogs') }}
        </p>
      </div>
    </div>

    <!-- Network -->
    <div
      v-else-if="activePanel === 'network'"
      class="devtools-body"
    >
      <div class="devtools-toolbar">
        <UInput
          v-model="networkFilter"
          size="xs"
          icon="i-lucide-search"
          :placeholder="t('apps.browser.devtoolsSearch')"
          class="flex-1"
        />
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-trash-2"
          :aria-label="t('apps.browser.devtoolsClear')"
          @click="browser.clearDevToolsForTab(tab.id, 'network')"
        />
      </div>
      <div class="devtools-list font-mono">
        <table
          v-if="networkEntries.length > 0"
          class="net-table"
        >
          <thead>
            <tr>
              <th>Status</th>
              <th>Method</th>
              <th>Type</th>
              <th>Time</th>
              <th>URL</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="entry in networkEntries"
              :key="entry.id"
              :class="{ 'net-error': entry.status === 'blocked' || entry.status === 'error' || (typeof entry.status === 'number' && entry.status >= 400) }"
            >
              <td>{{ entry.status }}</td>
              <td>{{ entry.method }}</td>
              <td>{{ entry.resourceType }}</td>
              <td>{{ entry.durationMs }} ms</td>
              <td class="truncate max-w-xs">
                {{ entry.url }}
                <span
                  v-if="entry.error"
                  class="text-error"
                > ({{ entry.error }})</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-else
          class="empty-note"
        >
          {{ t('apps.browser.devtoolsNoNetwork') }}
        </p>
      </div>
    </div>

    <!-- Application -->
    <div
      v-else-if="activePanel === 'application'"
      class="devtools-body"
    >
      <div class="devtools-toolbar">
        <span class="text-xs font-semibold">{{ t('apps.browser.siteData') }} · {{ formatFileSize(storageBytes) }}</span>
        <div class="flex gap-1">
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-refresh-cw"
            @click="refreshApplication"
          />
          <UButton
            size="xs"
            color="error"
            variant="soft"
            icon="i-lucide-trash-2"
            :label="t('apps.browser.clearSiteData')"
            @click="clearAllSiteStorage"
          />
        </div>
      </div>
      <div class="devtools-list">
        <div class="app-subsection">
          <div
            v-for="[key, value] in storageRows"
            :key="key"
            class="kv-row"
          >
            <code class="text-xs font-semibold">{{ key }}</code>
            <code class="text-xs truncate flex-1">{{ value }}</code>
            <UButton
              size="xs"
              variant="ghost"
              color="error"
              icon="i-lucide-x"
              @click="removeStorageKey(key)"
            />
          </div>
          <p
            v-if="storageRows.length === 0"
            class="empty-note"
          >
            {{ t('apps.browser.devtoolsNoStorage') }}
          </p>
        </div>

        <div class="app-subsection mt-2">
          <div class="text-xs font-semibold mb-1">
            {{ t('apps.browser.permissions') }}
          </div>
          <div
            v-for="item in summaries"
            :key="item.key"
            class="kv-row"
          >
            <span class="text-xs">{{ localized(item.label) }}</span>
            <UBadge
              size="xs"
              :color="item.status === 'allowed' ? 'success' : item.status === 'blocked' ? 'error' : item.status === 'host-required' ? 'warning' : 'neutral'"
              variant="subtle"
            >
              {{ item.status }}
            </UBadge>
          </div>
        </div>
      </div>
    </div>

    <!-- Device -->
    <div
      v-else
      class="devtools-body"
    >
      <div class="device-controls">
        <div class="flex flex-wrap gap-1.5">
          <UButton
            v-for="preset in devicePresets"
            :key="preset.id"
            size="xs"
            :variant="deviceWidth === preset.width && deviceHeight === preset.height ? 'solid' : 'outline'"
            :color="deviceWidth === preset.width && deviceHeight === preset.height ? 'primary' : 'neutral'"
            :label="preset.id === 'full' ? t('apps.browser.devtoolsDeviceFull') : preset.label"
            @click="emit('update:deviceWidth', preset.width); emit('update:deviceHeight', preset.height)"
          />
        </div>
        <div class="flex flex-wrap items-center gap-3 mt-2">
          <label class="device-input-label">
            <span>{{ t('apps.browser.devtoolsDeviceWidth') }}</span>
            <UInput
              v-model.number="customWidth"
              type="number"
              size="xs"
              class="w-24"
              min="0"
              max="2560"
            />
          </label>
          <label class="device-input-label">
            <span>{{ t('apps.browser.devtoolsDeviceHeight') }}</span>
            <UInput
              v-model.number="customHeight"
              type="number"
              size="xs"
              class="w-24"
              min="0"
              max="2000"
            />
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.devtools-panel {
  display: flex;
  flex-direction: column;
  height: var(--devtools-height, 240px);
  flex-shrink: 0;
  border-top: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
  font-size: 0.75rem;
}

@container browser (max-width: 520px) {
  .devtools-panel {
    position: absolute;
    inset: 0;
    height: 100% !important;
    z-index: 30;
    border-top: none;
  }
  .resize-bar {
    display: none;
  }
}

.resize-bar {
  height: 5px;
  cursor: ns-resize;
  background: transparent;
  &:hover { background: var(--ui-primary); opacity: 0.4; }
}

.devtools-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.25rem 0.5rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg);
}

.devtools-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.devtools-disabled {
  flex: 1 1 0%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 1rem;
  color: var(--ui-text-muted);
}

.devtools-body {
  flex: 1 1 0%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.devtools-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.375rem;
  padding: 0.375rem 0.5rem;
  border-bottom: 1px solid var(--ui-border);
}

.devtools-list {
  flex: 1 1 0%;
  overflow-y: auto;
  padding: 0.375rem 0.5rem;
}

.log-row {
  display: flex;
  gap: 0.5rem;
  padding: 0.25rem 0.375rem;
  border-bottom: 1px solid var(--ui-border);
  word-break: break-word;

  &.log-warn { background: color-mix(in srgb, var(--color-amber-500) 10%, transparent); }
  &.log-error { background: color-mix(in srgb, var(--color-red-500) 12%, transparent); color: var(--color-red-500); }
}

.log-level {
  font-weight: 600;
  width: 3rem;
  flex-shrink: 0;
}

.log-text {
  white-space: pre-wrap;
  flex: 1 1 0%;
}

.net-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;

  th, td {
    padding: 0.25rem 0.375rem;
    border-bottom: 1px solid var(--ui-border);
  }
  .net-error {
    color: var(--color-red-500);
  }
}

.kv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.25rem 0.375rem;
  border-bottom: 1px solid var(--ui-border);
}

.device-controls {
  padding: 0.75rem;
}

.device-input-label {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.75rem;
}

.empty-note {
  margin: 0.5rem 0;
  color: var(--ui-text-muted);
}
</style>
