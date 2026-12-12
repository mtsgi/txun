<script setup lang="ts">
import { resetApp } from '#layers/txunos-core/app/utils/app-reset'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import { formatFileSize } from '#layers/txunos-core/app/utils/file-browser'

const { windowId, defaults } = defineProps<{ windowId: string, defaults?: boolean }>()
const desktop = useDesktopStore()
const fs = useFileSystem()
const intent = useIntent(windowId)
const broker = useIntentStore()
const dialog = useWindowDialog()
const thumbnails = useThumbnail()
const { t, te, locale } = useI18n()
const msg = (key: string) => t('apps.settings.' + key)
const page = ref(defaults ? 'intent.title' : 'applications')
const search = ref('')
const reverse = ref(false)
const current = ref('')
const app = computed(() => desktop.apps.find(a => a.id === current.value))
const title = (a: AppMeta) => (te(a.nameKey) ? t(a.nameKey) : a.name)
const list = computed(() =>
  desktop.apps
    .filter(a => (title(a) + ' ' + a.id).toLowerCase().includes(search.value.toLowerCase()))
    .sort((a, b) => title(a).localeCompare(title(b)) * (reverse.value ? -1 : 1))
)
const links = computed(() =>
  [app.value?.repository, app.value?.website, app.value?.documentation].filter((s): s is string => !!s)
)
const associations = computed(() =>
  broker.preferences.defaults.filter(d => d.appId === current.value).map(d => d.key.action + ' ' + d.key.value)
)
type Size = number | string
const sizes = ref<Record<string, Size>>({})
const busy = ref(false)
const limit = ref(256)
const origin = ref<StorageEstimate>()
const scope = new URL(useRuntimeConfig().app.baseURL, location.origin).pathname.replace(/\/?$/, '/')
let controller: AbortController | undefined
function format(value?: Size) {
  return typeof value === 'number' ? formatFileSize(value) : msg(value ?? 'unmeasured')
}
function total(id: string) {
  const data = sizes.value[id + ':data']
  const cache = sizes.value[id + ':cache']
  return typeof data === 'number' && typeof cache === 'number' ? data + cache : undefined
}
const other = computed(() => {
  if (origin.value?.usage === undefined || !Object.keys(sizes.value).length) return
  return Math.max(
    0,
    origin.value.usage - Object.values(sizes.value).reduce<number>((sum, v) => sum + (typeof v === 'number' ? v : 0), 0)
  )
})
async function assets(signal: AbortSignal) {
  if (!globalThis.caches) throw new DOMException('Cache Storage', 'NotSupportedError')
  let sum = 0
  for (const name of await caches.keys()) {
    if (!name.startsWith('txunos:' + encodeURIComponent(scope) + ':v')) continue
    const cache = await caches.open(name)
    for (const key of await cache.keys()) {
      signal.throwIfAborted()
      const response = await cache.match(key)
      if (response) sum += (await response.blob()).size
    }
  }
  return sum
}
function cancel() {
  controller?.abort()
  busy.value = false
}
onBeforeUnmount(cancel)
async function measure(id?: string) {
  cancel()
  controller = new AbortController()
  const signal = controller.signal
  busy.value = true
  async function add(key: string, read: () => Promise<number>) {
    if (signal.aborted) return
    try {
      const value = await read()
      if (!signal.aborted) sizes.value[key] = value
    } catch (e) {
      if (!signal.aborted)
        sizes.value[key]
          = e instanceof DOMException && e.name === 'NotSupportedError' ? 'unsupportedStorage' : 'measurementError'
    }
  }
  try {
    if (!id) sizes.value = {}
    for (const a of desktop.apps) {
      if (id && id !== a.id) continue
      for (const area of ['data', 'cache'] as const) await add(a.id + ':' + area, useAppStorage(a.id, area).usage)
    }
    if (id || signal.aborted) return
    await add('shared', thumbnails.usage)
    await add('sw', () => assets(signal))
    for (const m of fs.mounts.value)
      if (m.kind === 'internal') await add('drive:' + m.id, () => fs.measureDrive(m.id, signal))
    if (!signal.aborted) origin.value = await fs.estimateStorage()
  } finally {
    if (!signal.aborted) busy.value = false
  }
}
watch([page, current], () => {
  cancel()
  if (app.value && page.value === 'applications') void measure(current.value)
  if (page.value === 'appStorage') {
    void thumbnails.limit().then((bytes) => {
      limit.value = bytes / 1048576
    })
    void thumbnails.usage().then((bytes) => {
      sizes.value.shared = bytes
    })
    void fs.estimateStorage().then((value) => {
      origin.value = value
    })
  }
})
async function execute(operation: () => Promise<unknown>) {
  try {
    await operation()
  } catch (e) {
    await dialog.alert({ title: msg('resetFailed'), description: String(e) })
  }
}
async function clear(area: 'data' | 'cache' | 'shared') {
  const id = current.value
  const label = area === 'shared' ? msg('sharedPreviews') : app.value && title(app.value)
  if (
    !(await dialog.confirm({
      title: label + ' · ' + msg(area === 'data' ? 'clearAppData' : 'clearAppCache'),
      description: msg(area === 'data' ? 'clearWarning' : 'cacheWarning'),
      destructive: true
    }))
  )
    return
  await execute(async () => {
    if (area === 'shared') {
      await thumbnails.clear()
      sizes.value.shared = await thumbnails.usage()
      return
    }
    if (area === 'cache') await useAppStorage(id, 'cache').clear()
    else if (!(await resetApp(desktop, id))) {
      await dialog.alert({ title: msg('resetFailed') })
      return
    }
    await measure(id)
  })
}
async function apply() {
  await execute(async () => {
    await thumbnails.setLimit(limit.value * 1048576)
    sizes.value.shared = await thumbnails.usage()
  })
}
void broker.initialize().catch(console.error)
</script>

<template>
  <div class="manager">
    <nav>
      <UButton
        v-for="key in ['applications', 'intent.title', 'appStorage']"
        :key="key"
        size="sm"
        :variant="key === page ? 'soft' : 'ghost'"
        @click="page = key; current = ''"
      >
        {{ msg(key) }}
      </UButton>
    </nav>
    <SettingsDefaultApps
      v-if="page === 'intent.title'"
      :window-id="windowId"
    />
    <template v-else-if="page === 'appStorage'">
      <p>{{ msg('logical') }}</p>
      <h3>{{ msg('estimated') }}</h3>
      <p>{{ format(origin?.usage) }} / {{ format(origin?.quota) }}</p>
      <h3>{{ msg('sharedPreviews') }} · {{ format(sizes.shared) }}</h3>
      <nav>
        <input
          v-model.number="limit"
          type="number"
          min="0"
          max="65536"
          aria-label="MiB"
        > MiB
        <UButton
          size="xs"
          @click="apply"
        >
          {{ msg('applyLimit') }}
        </UButton>
        <UButton
          size="xs"
          color="error"
          variant="soft"
          @click="clear('shared')"
        >
          {{ msg('clearAppCache') }}
        </UButton>
      </nav>
      <UButton
        size="sm"
        @click="busy ? cancel() : measure()"
      >
        {{
          busy ? t('core.desktop.dialog.cancel') : msg('measure')
        }}
      </UButton>
      <p
        v-for="m in fs.mounts.value.filter((m) => m.kind === 'internal')"
        :key="m.id"
      >
        {{ m.name }} · {{ format(sizes['drive:' + m.id]) }}
      </p>
      <p>Service Worker · {{ format(sizes.sw) }}</p>
      <p>{{ msg('other') }} · {{ format(other) }}</p>
      <table>
        <thead>
          <tr>
            <th>{{ msg('applications') }}</th>
            <th>{{ msg('userData') }}</th>
            <th>{{ msg('appCache') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="a in desktop.apps"
            :key="a.id"
          >
            <td>{{ title(a) }}</td>
            <td>{{ format(sizes[a.id + ':data']) }}</td>
            <td>{{ format(sizes[a.id + ':cache']) }}</td>
          </tr>
        </tbody>
      </table>
    </template>
    <template v-else-if="app">
      <nav>
        <UButton
          size="xs"
          variant="ghost"
          @click="current = ''"
        >
          ← {{ msg('applications') }}
        </UButton>
        <UButton
          size="sm"
          @click="desktop.openWindow(app)"
        >
          {{ msg('openApp') }}
        </UButton>
      </nav>
      <h3><UIcon :name="app.icon" /> {{ title(app) }}</h3>
      <p>{{ app.description?.[locale] ?? app.description?.en }}</p>
      <p>{{ app.package?.name ?? app.id }} {{ app.package?.version }}</p>
      <p>{{ [app.developer, app.license].filter(Boolean).join(' · ') }}</p>
      <button
        v-for="url in links"
        :key="url"
        class="link"
        @click="intent.dispatchIntent({ action: 'open', items: [{ kind: 'url', url }] })"
      >
        {{ url }}
      </button>
      <h3>{{ msg('appStorage') }} · {{ format(total(app.id)) }}</h3>
      <div
        v-for="area in ['data', 'cache'] as const"
        :key="area"
        class="line"
      >
        {{ msg(area === 'data' ? 'userData' : 'appCache') }} · {{ format(sizes[app.id + ':' + area]) }}
        <UButton
          size="xs"
          color="error"
          variant="soft"
          :disabled="busy"
          @click="clear(area)"
        >
          {{
            msg(area === 'data' ? 'clearAppData' : 'clearAppCache')
          }}
        </UButton>
      </div>
      <h3>Intent</h3>
      <p
        v-for="(rule, i) in app.intents"
        :key="i"
      >
        {{ rule.actions.join(', ') }} · {{ rule.kind }}
        {{ [...(rule.extensions ?? []), ...(rule.mimeTypes ?? []), ...(rule.urls?.map((u) => u.scheme) ?? [])].join(', ') }}
      </p>
      <p>{{ msg('intent.title') }} · {{ associations.join(', ') || '—' }}</p>
    </template>
    <template v-else>
      <nav>
        <UInput
          v-model="search"
          class="flex-1"
          :placeholder="msg('intent.search')"
        /><UButton
          variant="outline"
          @click="reverse = !reverse"
        >
          {{ reverse ? 'Z–A' : 'A–Z' }}
        </UButton>
      </nav>
      <button
        v-for="a in list"
        :key="a.id"
        class="line entry"
        @click="current = a.id"
      >
        <UIcon
          :name="a.icon"
          class="size-5 text-primary"
        />
        <span>{{ title(a) }}<small>{{ a.description?.[locale] ?? a.description?.en }}</small></span>
        ›
      </button>
    </template>
  </div>
</template>

<style scoped>
.manager {
  padding: 14px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
nav,
.line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.line {
  justify-content: space-between;
}
.entry {
  padding: 9px;
  width: 100%;
  text-align: left;
  border-radius: 8px;
  cursor: pointer;
  margin: 0;
}
.entry:hover,
input {
  background: var(--ui-bg-muted);
}
.entry span {
  flex: 1;
}
small {
  display: block;
  color: var(--ui-text-muted);
}
p {
  margin-bottom: 6px;
}
input {
  width: 80px;
  border: 1px solid var(--ui-border);
  padding: 5px;
}
h3 {
  font-weight: 600;
  margin: 16px 0 8px;
}
.link {
  display: block;
  color: var(--ui-primary);
  cursor: pointer;
}
table {
  width: 100%;
  text-align: left;
}
td,
th {
  padding: 5px 0;
  border-bottom: 1px solid var(--ui-border);
}
</style>
