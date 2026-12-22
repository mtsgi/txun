<script setup lang="ts">
import { formatFileSize } from '#layers/txunos-core/app/utils/file-browser'
import type { SearchEngineId } from '../../types/browser'
import type { LocalProject, SiteId, WebAppRecord } from '../../types/site'
import { useBrowserStore } from '../../stores/browser'
import { formatSiteLabel, SEARCH_ENGINES } from '../../utils/address'

const props = defineProps<{
  windowId: string
}>()

const emit = defineEmits<{
  close: []
  openUrl: [url: string]
  openProject: [project: LocalProject]
  editWebApp: [record: WebAppRecord]
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const desktop = useDesktopStore()
const dialog = useWindowDialog(props.windowId)
const fileDialog = useFileDialog(props.windowId)
const { notify } = useDesktopNotification()

type SettingsTab = 'general' | 'sites' | 'projects' | 'webApps' | 'history' | 'downloads'
const activeTab = ref<SettingsTab>('general')

const homeMode = ref(browser.settings.homeMode)
const homeUrl = ref(browser.settings.homeUrl)
const searchEngine = ref<SearchEngineId>(browser.settings.searchEngine)
const customSearchUrl = ref(browser.settings.customSearchUrl)
const restoreSession = ref(browser.settings.restoreSession)
const autoSuspendMinutes = ref(browser.settings.autoSuspendMinutes)
const preferSingleHtmlFallback = ref(browser.settings.preferSingleHtmlFallback)

const historyQuery = ref('')
const siteUsageMap = ref<Record<string, number>>({})

const allManagedSiteIds = computed<SiteId[]>(() => {
  const ids = new Set<SiteId>([
    ...Object.keys(browser.sitePermissions),
    ...Object.keys(browser.knownStorageSites),
    ...browser.projects.map(p => p.siteId),
    ...browser.webApps.map(w => w.siteId)
  ])
  return [...ids].sort()
})

const filteredHistory = computed(() => {
  const q = historyQuery.value.trim().toLowerCase()
  if (!q) return browser.history
  return browser.history.filter(h =>
    h.url.toLowerCase().includes(q) || h.title.toLowerCase().includes(q)
  )
})

async function measureAllSites(): Promise<void> {
  const next: Record<string, number> = {}
  for (const sid of allManagedSiteIds.value) {
    if (sid.startsWith('local:')) {
      next[sid] = await browser.measureSiteStorage(sid).catch(() => 0)
    }
  }
  siteUsageMap.value = next
}

watch(activeTab, (tab) => {
  if (tab === 'sites') void measureAllSites()
})

async function saveGeneral(): Promise<void> {
  const trimmedHome = homeUrl.value.trim()
  const normalizedHome = trimmedHome
    ? (/^https?:\/\//i.test(trimmedHome) ? trimmedHome : `https://${trimmedHome}`)
    : browser.settings.homeUrl
  homeUrl.value = normalizedHome
  await browser.updateSettings({
    homeMode: homeMode.value,
    homeUrl: normalizedHome,
    searchEngine: searchEngine.value,
    customSearchUrl: customSearchUrl.value.trim(),
    restoreSession: restoreSession.value,
    autoSuspendMinutes: autoSuspendMinutes.value,
    preferSingleHtmlFallback: preferSingleHtmlFallback.value
  })
  notify(t('apps.browser.settingsSave'), { type: 'success' })
}

async function pickDownloadDir(): Promise<void> {
  const dir = await fileDialog.openDirectory({
    title: t('apps.browser.changeDownloadDir'),
    initialDirectory: browser.settings.defaultDownloadDir
  })
  if (dir) await browser.updateSettings({ defaultDownloadDir: dir })
}

async function handleClearSiteData(siteId: SiteId): Promise<void> {
  const ok = await dialog.confirm({
    title: t('apps.browser.clearSiteData'),
    description: t('apps.browser.clearSiteDataConfirm'),
    destructive: true
  })
  if (!ok) return
  if (await browser.clearSiteData(desktop, siteId)) {
    notify(t('apps.browser.siteDataCleared'), { type: 'success' })
    await measureAllSites()
  }
}

async function handleResetSitePerms(siteId: SiteId): Promise<void> {
  await browser.resetSitePermissions(siteId)
  notify(t('apps.browser.permissionsReset'), { type: 'info' })
}

async function handleClearHistory(): Promise<void> {
  const ok = await dialog.confirm({
    title: t('apps.browser.clearHistory'),
    description: t('apps.browser.clearHistoryConfirm'),
    destructive: true
  })
  if (ok) await browser.clearHistory()
}

const registeredProjects = computed(() => browser.projects)
const registeredWebApps = computed(() => browser.webApps)
const totalHistoryCount = computed(() => browser.history.length)
const defaultDownloadDir = computed(() => browser.settings.defaultDownloadDir)

function isPinnedToTaskbar(record: WebAppRecord): boolean {
  return desktop.pinnedAppIds.includes(`webapp:${record.id}`)
}

function removeRegisteredProject(id: string): void {
  void browser.removeProject(id)
}

function removeHistoryItem(id: string): void {
  void browser.deleteHistoryEntry(id)
}

function launchWebApp(record: WebAppRecord): void {
  const app = desktop.apps.find(a => a.id === `webapp:${record.id}`)
  if (app) desktop.openWindow(app)
}

function togglePinWebApp(record: WebAppRecord): void {
  const appId = `webapp:${record.id}`
  if (desktop.pinnedAppIds.includes(appId)) desktop.unpinAppFromTaskbar(appId)
  else desktop.pinAppToTaskbar(appId)
}

async function handleUnregisterWebApp(record: WebAppRecord): Promise<void> {
  let deleteSiteData = false
  if (record.kind === 'local') {
    const choice = await dialog.choose({
      title: `${t('apps.settings.unregisterTitle')} · ${record.name}`,
      description: t('apps.settings.unregisterDescription'),
      choices: [
        { id: 'keep', label: t('apps.settings.unregisterKeepData') },
        { id: 'delete', label: t('apps.settings.unregisterDeleteData'), destructive: true }
      ]
    })
    if (!choice) return
    deleteSiteData = choice === 'delete'
  } else {
    const ok = await dialog.confirm({
      title: `${t('apps.settings.unregisterTitle')} · ${record.name}`,
      description: t('apps.settings.unregisterDescription'),
      destructive: true
    })
    if (!ok) return
  }
  await browser.unregisterWebApp(record.id, { deleteSiteData })
}
</script>

<template>
  <div class="settings-overlay">
    <div class="settings-header">
      <div class="flex items-center gap-2">
        <UIcon
          name="i-lucide-settings"
          class="size-4 text-primary"
        />
        <h2 class="text-sm font-semibold m-0">
          {{ t('apps.browser.settingsTitle') }}
        </h2>
      </div>
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-lucide-x"
        @click="emit('close')"
      />
    </div>

    <div class="settings-tabs">
      <UButton
        v-for="tab in (['general', 'sites', 'projects', 'webApps', 'history', 'downloads'] as const)"
        :key="tab"
        size="xs"
        :variant="activeTab === tab ? 'soft' : 'ghost'"
        :color="activeTab === tab ? 'primary' : 'neutral'"
        :label="t(`apps.browser.settingsTab${tab.charAt(0).toUpperCase() + tab.slice(1)}`)"
        @click="activeTab = tab"
      />
    </div>

    <div class="settings-body">
      <!-- 一般 -->
      <template v-if="activeTab === 'general'">
        <div class="field-group">
          <label class="field-label">{{ t('apps.browser.settingsHomeMode') }}</label>
          <div class="flex gap-2">
            <UButton
              size="xs"
              :variant="homeMode === 'integrated' ? 'solid' : 'outline'"
              :color="homeMode === 'integrated' ? 'primary' : 'neutral'"
              :label="t('apps.browser.settingsHomeIntegrated')"
              @click="homeMode = 'integrated'"
            />
            <UButton
              size="xs"
              :variant="homeMode === 'custom' ? 'solid' : 'outline'"
              :color="homeMode === 'custom' ? 'primary' : 'neutral'"
              :label="t('apps.browser.settingsHomeCustom')"
              @click="homeMode = 'custom'"
            />
          </div>
        </div>

        <div class="field-group">
          <label class="field-label">{{ t('apps.browser.settingsHomepage') }}</label>
          <UInput
            v-model="homeUrl"
            size="sm"
            placeholder="https://example.com"
          />
        </div>

        <div class="field-group">
          <label class="field-label">{{ t('apps.browser.settingsSearchEngine') }}</label>
          <div class="flex flex-wrap gap-1.5">
            <UButton
              v-for="(engine, key) in SEARCH_ENGINES"
              :key="key"
              size="xs"
              :variant="searchEngine === key ? 'solid' : 'outline'"
              :color="searchEngine === key ? 'primary' : 'neutral'"
              :label="engine.label"
              @click="searchEngine = key"
            />
            <UButton
              size="xs"
              :variant="searchEngine === 'custom' ? 'solid' : 'outline'"
              :color="searchEngine === 'custom' ? 'primary' : 'neutral'"
              label="Custom"
              @click="searchEngine = 'custom'"
            />
          </div>
          <UInput
            v-if="searchEngine === 'custom'"
            v-model="customSearchUrl"
            size="xs"
            :placeholder="t('apps.browser.settingsCustomSearchUrl')"
            class="mt-1"
          />
        </div>

        <div class="row-between">
          <span class="text-xs">{{ t('apps.browser.settingsRestoreSession') }}</span>
          <USwitch
            v-model="restoreSession"
            size="sm"
          />
        </div>

        <div class="field-group">
          <label class="field-label">{{ t('apps.browser.settingsAutoSuspend') }}</label>
          <div class="flex flex-wrap gap-1.5">
            <UButton
              v-for="mins in [0, 5, 15, 30, 60]"
              :key="mins"
              size="xs"
              :variant="autoSuspendMinutes === mins ? 'solid' : 'outline'"
              :color="autoSuspendMinutes === mins ? 'primary' : 'neutral'"
              :label="mins === 0 ? t('apps.browser.settingsAutoSuspendOff') : t('apps.browser.settingsAutoSuspendMinutes', { minutes: mins })"
              @click="autoSuspendMinutes = mins"
            />
          </div>
        </div>

        <div class="row-between">
          <span class="text-xs">{{ t('apps.browser.settingsSingleHtmlFallback') }}</span>
          <USwitch
            v-model="preferSingleHtmlFallback"
            size="sm"
          />
        </div>

        <div>
          <UButton
            size="sm"
            color="primary"
            :label="t('apps.browser.settingsSave')"
            @click="saveGeneral"
          />
        </div>

        <UAlert
          color="neutral"
          variant="soft"
          icon="i-lucide-shield"
          :description="t('apps.browser.settingsSandboxInfo')"
        />
      </template>

      <!-- サイトと権限 -->
      <template v-else-if="activeTab === 'sites'">
        <div
          v-for="sid in allManagedSiteIds"
          :key="sid"
          class="list-card"
        >
          <div class="row-between">
            <strong class="text-xs truncate">{{ formatSiteLabel(sid) }}</strong>
            <span
              v-if="sid.startsWith('local:')"
              class="text-xs font-mono text-muted"
            >
              {{ formatFileSize(siteUsageMap[sid] ?? 0) }}
            </span>
          </div>
          <code class="text-[11px] text-muted break-all">{{ sid }}</code>
          <div class="flex flex-wrap gap-1.5 mt-1">
            <UButton
              size="xs"
              variant="outline"
              color="neutral"
              :label="t('apps.browser.resetPermissions')"
              @click="handleResetSitePerms(sid)"
            />
            <UButton
              v-if="sid.startsWith('local:')"
              size="xs"
              color="error"
              variant="soft"
              :label="t('apps.browser.clearSiteData')"
              @click="handleClearSiteData(sid)"
            />
          </div>
        </div>
        <p
          v-if="allManagedSiteIds.length === 0"
          class="text-xs text-muted"
        >
          {{ t('apps.browser.settingsNoSites') }}
        </p>
      </template>

      <!-- 登録済みローカルプロジェクト -->
      <template v-else-if="activeTab === 'projects'">
        <div
          v-for="project in registeredProjects"
          :key="project.id"
          class="list-card"
        >
          <div class="row-between">
            <strong class="text-xs">{{ project.name }}</strong>
            <UBadge
              size="xs"
              variant="subtle"
            >
              {{ project.mode.toUpperCase() }}
            </UBadge>
          </div>
          <code class="text-[11px] text-muted">{{ project.rootRef.mountId }}:{{ project.rootRef.path }} ({{ project.entryPage }})</code>
          <div class="flex flex-wrap gap-1.5 mt-1">
            <UButton
              size="xs"
              variant="soft"
              icon="i-lucide-play"
              :label="t('apps.browser.projectOpen')"
              @click="emit('openProject', project); emit('close')"
            />
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              :label="t('apps.browser.projectUnregister')"
              @click="removeRegisteredProject(project.id)"
            />
          </div>
        </div>
        <p
          v-if="registeredProjects.length === 0"
          class="text-xs text-muted"
        >
          {{ t('apps.browser.homeNoProjects') }}
        </p>
      </template>

      <!-- 独立 Web アプリ -->
      <template v-else-if="activeTab === 'webApps'">
        <div
          v-for="record in registeredWebApps"
          :key="record.id"
          class="list-card"
        >
          <div class="row-between">
            <div class="flex items-center gap-2 min-w-0">
              <img
                v-if="record.iconUrl"
                :src="record.iconUrl"
                :alt="record.name"
                class="size-4 rounded-sm object-cover"
              >
              <UIcon
                v-else
                :name="record.icon"
                class="size-4 text-primary"
              />
              <strong class="text-xs truncate">{{ record.name }}</strong>
            </div>
            <UBadge
              size="xs"
              :color="record.kind === 'local' ? 'primary' : 'neutral'"
              variant="subtle"
            >
              {{ record.kind === 'local' ? t('apps.browser.siteTypeLocal') : t('apps.browser.siteTypeExternal') }}
            </UBadge>
          </div>
          <code class="text-[11px] text-muted break-all">{{ record.startUrl }} · scope: {{ record.scope }}</code>
          <div class="flex flex-wrap gap-1.5 mt-1">
            <UButton
              size="xs"
              variant="soft"
              icon="i-lucide-external-link"
              :label="t('apps.browser.webAppOpen')"
              @click="launchWebApp(record)"
            />
            <UButton
              size="xs"
              variant="outline"
              color="neutral"
              icon="i-lucide-pencil"
              :label="t('apps.browser.webAppEdit')"
              @click="emit('editWebApp', record)"
            />
            <UButton
              size="xs"
              variant="outline"
              color="neutral"
              :icon="isPinnedToTaskbar(record) ? 'i-lucide-pin-off' : 'i-lucide-pin'"
              :label="isPinnedToTaskbar(record) ? t('apps.settings.unpinFromTaskbar') : t('apps.settings.pinToTaskbar')"
              @click="togglePinWebApp(record)"
            />
            <UButton
              size="xs"
              color="error"
              variant="soft"
              icon="i-lucide-trash-2"
              :label="t('apps.browser.webAppUnregister')"
              @click="handleUnregisterWebApp(record)"
            />
          </div>
        </div>
        <p
          v-if="registeredWebApps.length === 0"
          class="text-xs text-muted"
        >
          {{ t('apps.browser.settingsNoWebApps') }}
        </p>
      </template>

      <!-- 閲覧履歴 -->
      <template v-else-if="activeTab === 'history'">
        <div class="flex items-center gap-2">
          <UInput
            v-model="historyQuery"
            size="xs"
            icon="i-lucide-search"
            :placeholder="t('apps.browser.searchHistory')"
            class="flex-1"
          />
          <UButton
            size="xs"
            color="error"
            variant="soft"
            :disabled="totalHistoryCount === 0"
            :label="t('apps.browser.clearHistory')"
            @click="handleClearHistory"
          />
        </div>
        <div
          v-for="item in filteredHistory"
          :key="item.id"
          class="history-row"
        >
          <button
            type="button"
            class="history-link"
            @click="emit('openUrl', item.url); emit('close')"
          >
            <span class="font-medium truncate">{{ item.title || item.url }}</span>
            <span class="text-[11px] text-muted truncate">{{ item.url }}</span>
          </button>
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-x"
            :aria-label="t('apps.browser.deleteHistoryItem')"
            @click="removeHistoryItem(item.id)"
          />
        </div>
        <p
          v-if="filteredHistory.length === 0"
          class="text-xs text-muted"
        >
          {{ t('apps.browser.noHistory') }}
        </p>
      </template>

      <!-- ダウンロード -->
      <template v-else>
        <div class="list-card">
          <div class="row-between">
            <div>
              <div class="text-xs font-medium">
                {{ t('apps.browser.downloadDir') }}
              </div>
              <code class="text-[11px] text-muted">{{ defaultDownloadDir.mountId }}:{{ defaultDownloadDir.path }}</code>
            </div>
            <UButton
              size="xs"
              variant="outline"
              color="neutral"
              icon="i-lucide-folder-open"
              :label="t('apps.browser.changeDownloadDir')"
              @click="pickDownloadDir"
            />
          </div>
          <p class="text-[11px] text-muted m-0">
            {{ t('apps.browser.downloadExternalNotice') }}
          </p>
        </div>
      </template>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.settings-overlay {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: flex;
  flex-direction: column;
  background: var(--ui-bg);
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.625rem 0.875rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
}

.settings-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
}

.settings-body {
  flex: 1 1 0%;
  overflow-y: auto;
  padding: 0.875rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  max-width: 44rem;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.field-label {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--ui-text-muted);
}

.row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.list-card {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  padding: 0.625rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
}

.history-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  border-radius: 0.5rem;
  border: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
}

.history-link {
  flex: 1 1 0%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  text-align: left;
  background: transparent;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 0.75rem;
}
</style>
