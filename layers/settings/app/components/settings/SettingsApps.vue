<script setup lang="ts">
import type { AppExtraStorageScope, AppMeta, AppPermissionSummary } from '#layers/txunos-core/app/stores/desktop'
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
const filterKind = ref<'all' | 'standard' | 'web-app'>('all')
const reverse = ref(false)
const current = ref('')
const app = computed(() => desktop.apps.find(a => a.id === current.value))
const title = (a: AppMeta) => (a.nameKey && te(a.nameKey) ? t(a.nameKey) : a.name)
const isWebApp = (a: AppMeta) => a.appType === 'web-app'
const list = computed(() =>
  desktop.apps
    .filter((a) => {
      if (filterKind.value === 'web-app' && !isWebApp(a)) return false
      if (filterKind.value === 'standard' && isWebApp(a)) return false
      return (title(a) + ' ' + a.id + ' ' + (a.storage?.targetLabel ?? '')).toLowerCase().includes(search.value.toLowerCase())
    })
    .sort((a, b) => title(a).localeCompare(title(b)) * (reverse.value ? -1 : 1))
)
const links = computed(() =>
  [app.value?.repository, app.value?.website, app.value?.documentation].filter((s): s is string => !!s)
)
const associations = computed(() =>
  broker.preferences.defaults.filter(d => d.appId === current.value).map(d => d.key.action + ' ' + d.key.value)
)
const appPermissions = computed<AppPermissionSummary[]>(() => app.value?.storage?.permissions?.() ?? [])
const isPinned = computed(() => Boolean(app.value && desktop.pinnedAppIds.includes(app.value.id)))

function localizedText(map?: Partial<Record<'en' | 'ja', string>>): string {
  if (!map) return ''
  const lang = locale.value === 'ja' ? 'ja' : 'en'
  return map[lang] ?? map.en ?? map.ja ?? ''
}

function permissionBadge(status: AppPermissionSummary['status']): { label: string, color: 'success' | 'error' | 'neutral' | 'warning' } {
  switch (status) {
    case 'allowed': return { label: msg('permissionAllowed'), color: 'success' }
    case 'blocked': return { label: msg('permissionBlocked'), color: 'error' }
    case 'host-required': return { label: msg('permissionHostRequired'), color: 'warning' }
    default: return { label: msg('permissionUnavailable'), color: 'neutral' }
  }
}

type Size = number | string
const sizes = ref<Record<string, Size>>({})
const extraScopes = ref<AppExtraStorageScope[]>([])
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

// 重複計上を防ぐため、共有 storageKey ごとに一度だけ合算する。
const countedTotal = computed(() => {
  const seenStorageKeys = new Set<string>()
  let sum = 0
  for (const a of desktop.apps) {
    const key = a.storage?.storageKey
    const data = sizes.value[a.id + ':data']
    if (typeof data === 'number') {
      if (!key || !seenStorageKeys.has(key)) {
        if (key) seenStorageKeys.add(key)
        sum += data
      }
    }
    const cache = sizes.value[a.id + ':cache']
    if (typeof cache === 'number') sum += cache
  }
  for (const extra of extraScopes.value) {
    if (!seenStorageKeys.has(extra.storageKey)) {
      seenStorageKeys.add(extra.storageKey)
      sum += extra.bytes
    }
  }
  for (const [k, v] of Object.entries(sizes.value)) {
    if ((k === 'shared' || k === 'sw' || k.startsWith('drive:')) && typeof v === 'number') {
      sum += v
    }
  }
  return sum
})

const other = computed(() => {
  if (origin.value?.usage === undefined || !Object.keys(sizes.value).length) return
  return Math.max(0, origin.value.usage - countedTotal.value)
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
    if (!id) {
      sizes.value = {}
      extraScopes.value = []
    }
    for (const a of desktop.apps) {
      if (id && id !== a.id) continue
      const measureData = a.storage?.measureData ?? useAppStorage(a.id, 'data').usage
      const measureCache = a.storage?.measureCache ?? useAppStorage(a.id, 'cache').usage
      await add(a.id + ':data', measureData)
      await add(a.id + ':cache', measureCache)
    }
    if (id || signal.aborted) return
    const collected: AppExtraStorageScope[] = []
    const seenExtra = new Set<string>(
      desktop.apps
        .map(a => a.storage?.storageKey)
        .filter((key): key is string => Boolean(key))
    )
    for (const a of desktop.apps) {
      if (!a.storage?.extraScopes) continue
      try {
        for (const item of await a.storage.extraScopes()) {
          if (signal.aborted) return
          if (seenExtra.has(item.storageKey)) continue
          seenExtra.add(item.storageKey)
          collected.push(item)
        }
      } catch {
        // 個別の計測失敗は他項目の計測を止めない。
      }
    }
    if (!signal.aborted) extraScopes.value = collected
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
  const currentApp = app.value
  const label = area === 'shared' ? msg('sharedPreviews') : currentApp && title(currentApp)
  const warning = area === 'data'
    ? (localizedText(currentApp?.storage?.clearWarning) || msg('clearWarning'))
    : msg('cacheWarning')
  if (
    !(await dialog.confirm({
      title: label + ' · ' + msg(area === 'data' ? 'clearAppData' : 'clearAppCache'),
      description: warning,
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
    if (area === 'cache') {
      if (currentApp?.storage?.clearCache) await currentApp.storage.clearCache()
      else await useAppStorage(id, 'cache').clear()
    } else {
      const ok = currentApp?.storage?.clearData
        ? await currentApp.storage.clearData(desktop)
        : await resetApp(desktop, id)
      if (!ok) {
        await dialog.alert({ title: msg('resetFailed') })
        return
      }
    }
    await measure(id)
  })
}

async function clearExtraScope(entry: AppExtraStorageScope) {
  if (!entry.clear) return
  if (
    !(await dialog.confirm({
      title: entry.label + ' · ' + msg('clearAppData'),
      description: msg('clearSiteDataWarning'),
      destructive: true
    }))
  )
    return
  await execute(async () => {
    const ok = await entry.clear!(desktop)
    if (!ok) {
      await dialog.alert({ title: msg('resetFailed') })
      return
    }
    await measure()
  })
}

async function unregisterCurrentApp() {
  const target = app.value
  if (!target?.storage?.unregister) return
  let deleteSiteData = false
  if (target.storage.canDeleteDataOnUnregister) {
    const choice = await dialog.choose({
      title: msg('unregisterTitle') + ' · ' + title(target),
      description: msg('unregisterDescription'),
      choices: [
        { id: 'keep', label: msg('unregisterKeepData') },
        { id: 'delete', label: msg('unregisterDeleteData'), destructive: true }
      ]
    })
    if (!choice) return
    deleteSiteData = choice === 'delete'
  } else {
    const confirmed = await dialog.confirm({
      title: msg('unregisterTitle') + ' · ' + title(target),
      description: msg('unregisterDescription'),
      confirmLabel: msg('unregisterConfirm'),
      destructive: true
    })
    if (!confirmed) return
  }
  await execute(async () => {
    const ok = await target.storage!.unregister!({ deleteSiteData })
    if (!ok) {
      await dialog.alert({ title: msg('unregisterFailed') })
      return
    }
    current.value = ''
  })
}

function togglePinCurrentApp() {
  const target = app.value
  if (!target) return
  if (desktop.pinnedAppIds.includes(target.id)) desktop.unpinAppFromTaskbar(target.id)
  else desktop.pinAppToTaskbar(target.id)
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
            <td>
              {{ title(a) }}
              <UBadge
                v-if="isWebApp(a)"
                size="xs"
                color="info"
                variant="subtle"
                class="ml-1"
              >
                {{ msg('appTypeWebApp') }}
              </UBadge>
              <UBadge
                v-if="a.storage?.shared"
                size="xs"
                color="neutral"
                variant="subtle"
                class="ml-1"
              >
                {{ msg('sharedStorageBadge') }}
              </UBadge>
            </td>
            <td>{{ format(sizes[a.id + ':data']) }}</td>
            <td>{{ format(sizes[a.id + ':cache']) }}</td>
          </tr>
        </tbody>
      </table>
      <template v-if="extraScopes.length > 0">
        <h3>{{ msg('sharedStorageSites') }}</h3>
        <div
          v-for="entry in extraScopes"
          :key="entry.storageKey"
          class="line"
        >
          <span>{{ entry.label }} · {{ format(entry.bytes) }}</span>
          <UButton
            v-if="entry.clear"
            size="xs"
            color="error"
            variant="soft"
            :disabled="busy"
            @click="clearExtraScope(entry)"
          >
            {{ msg('clearAppData') }}
          </UButton>
        </div>
      </template>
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
        <UButton
          size="xs"
          variant="outline"
          color="neutral"
          :icon="isPinned ? 'i-lucide-pin-off' : 'i-lucide-pin'"
          @click="togglePinCurrentApp"
        >
          {{ isPinned ? msg('unpinFromTaskbar') : msg('pinToTaskbar') }}
        </UButton>
        <UButton
          v-if="app.storage?.unregister"
          size="xs"
          color="error"
          variant="outline"
          icon="i-lucide-trash-2"
          @click="unregisterCurrentApp"
        >
          {{ msg('unregisterWebApp') }}
        </UButton>
      </nav>
      <h3 class="detail-heading">
        <img
          v-if="app.iconUrl"
          :src="app.iconUrl"
          :alt="title(app)"
          class="size-5 rounded-sm object-cover"
        >
        <UIcon
          v-else
          :name="app.icon"
          :style="app.themeColor ? { color: app.themeColor } : undefined"
        />
        <span>{{ title(app) }}</span>
        <UBadge
          size="xs"
          :color="isWebApp(app) ? 'info' : 'neutral'"
          variant="subtle"
        >
          {{ isWebApp(app) ? msg('appTypeWebApp') : msg('appTypeStandard') }}
        </UBadge>
      </h3>
      <p>{{ localizedText(app.description) }}</p>
      <p v-if="app.storage?.targetLabel">
        {{ app.storage.targetLabel }}
      </p>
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
      <template v-if="appPermissions.length > 0">
        <h3>{{ msg('sitePermissions') }}</h3>
        <div
          v-for="perm in appPermissions"
          :key="perm.key"
          class="line"
        >
          <span>
            {{ localizedText(perm.label) }}
            <small v-if="perm.detail">{{ localizedText(perm.detail) }}</small>
          </span>
          <UBadge
            size="xs"
            :color="permissionBadge(perm.status).color"
            variant="subtle"
          >
            {{ permissionBadge(perm.status).label }}
          </UBadge>
        </div>
      </template>
      <h3>{{ msg('appStorage') }} · {{ format(total(app.id)) }}</h3>
      <p
        v-if="app.storage?.sharedDescription"
        class="muted-note"
      >
        {{ localizedText(app.storage.sharedDescription) }}
      </p>
      <div
        v-for="area in ['data', 'cache'] as const"
        :key="area"
        class="line"
      >
        {{ msg(area === 'data' ? 'userData' : 'appCache') }} · {{ format(sizes[app.id + ':' + area]) }}
        <UButton
          v-if="area === 'cache' || app.storage?.canClearData !== false"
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
        />
        <UButton
          variant="outline"
          @click="reverse = !reverse"
        >
          {{ reverse ? 'Z–A' : 'A–Z' }}
        </UButton>
      </nav>
      <nav>
        <UButton
          v-for="kind in (['all', 'standard', 'web-app'] as const)"
          :key="kind"
          size="xs"
          :variant="filterKind === kind ? 'soft' : 'ghost'"
          @click="filterKind = kind"
        >
          {{ kind === 'all' ? msg('appFilterAll') : kind === 'standard' ? msg('appFilterStandard') : msg('appFilterWebApp') }}
        </UButton>
      </nav>
      <button
        v-for="a in list"
        :key="a.id"
        class="line entry"
        @click="current = a.id"
      >
        <img
          v-if="a.iconUrl"
          :src="a.iconUrl"
          :alt="title(a)"
          class="size-5 rounded-sm object-cover"
        >
        <UIcon
          v-else
          :name="a.icon"
          class="size-5 text-primary"
          :style="a.themeColor ? { color: a.themeColor } : undefined"
        />
        <span>
          {{ title(a) }}
          <UBadge
            size="xs"
            :color="isWebApp(a) ? 'info' : 'neutral'"
            variant="subtle"
            class="ml-1"
          >
            {{ isWebApp(a) ? msg('appTypeWebApp') : msg('appTypeStandard') }}
          </UBadge>
          <small>{{ localizedText(a.description) || a.storage?.targetLabel }}</small>
        </span>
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
.detail-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.muted-note {
  color: var(--ui-text-muted);
  font-size: 12px;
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
