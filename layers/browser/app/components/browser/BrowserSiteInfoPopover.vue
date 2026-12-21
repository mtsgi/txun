<script setup lang="ts">
import { formatFileSize } from '#layers/txunos-core/app/utils/file-browser'
import type { BrowserTab } from '../../types/browser'
import type { VirtualSiteMode } from '../../types/runtime'
import { useBrowserStore } from '../../stores/browser'
import { makeExternalSiteId, makeLocalSiteId } from '../../utils/address'

const props = defineProps<{
  windowId: string
  tab: BrowserTab
}>()

const emit = defineEmits<{
  close: []
  changeRoot: []
  changeMode: [mode: VirtualSiteMode]
  toggleLiveReload: [enabled: boolean]
}>()

const { t, locale } = useI18n()
const browser = useBrowserStore()
const desktop = useDesktopStore()
const dialog = useWindowDialog(props.windowId)
const { notify } = useDesktopNotification()

const siteId = computed(() => {
  if (props.tab.kind === 'local' && props.tab.localRoot) {
    return makeLocalSiteId(props.tab.localRoot.mountId, props.tab.localRoot.path)
  }
  if (props.tab.kind === 'web') {
    return makeExternalSiteId(props.tab.url)
  }
  return null
})

const siteKind = computed<'local' | 'external'>(() => (props.tab.kind === 'local' ? 'local' : 'external'))
const permissions = computed(() => siteId.value ? browser.getPermissions(siteId.value, siteKind.value) : null)
const summaries = computed(() => siteId.value ? browser.getPermissionSummaries(siteId.value) : [])
const project = computed(() => siteId.value ? browser.projects.find(p => p.siteId === siteId.value) : undefined)

const newOrigin = ref('')
const originError = ref('')
const storageBytes = ref<number | null>(null)
const projectName = ref('')

async function refreshUsage(): Promise<void> {
  if (!siteId.value || siteKind.value !== 'local') {
    storageBytes.value = null
    return
  }
  storageBytes.value = await browser.measureSiteStorage(siteId.value).catch(() => null)
}

watch([siteId, project], () => {
  projectName.value = project.value?.name || props.tab.title || 'Local Site'
  void refreshUsage()
}, { immediate: true })

function localized(map?: Partial<Record<'en' | 'ja', string>>): string {
  if (!map) return ''
  return locale.value === 'ja' ? (map.ja ?? map.en ?? '') : (map.en ?? map.ja ?? '')
}

function statusBadge(status: 'allowed' | 'blocked' | 'unavailable' | 'host-required'): { label: string, color: 'success' | 'error' | 'neutral' | 'warning' } {
  switch (status) {
    case 'allowed': return { label: t('apps.browser.permAllowed'), color: 'success' }
    case 'blocked': return { label: t('apps.browser.permBlocked'), color: 'error' }
    case 'host-required': return { label: t('apps.browser.permHostRequired'), color: 'warning' }
    default: return { label: t('apps.browser.permUnavailable'), color: 'neutral' }
  }
}

async function setJs(enabled: boolean): Promise<void> {
  if (!siteId.value) return
  await browser.updateSitePermissions(siteId.value, siteKind.value, { javascript: enabled })
}

async function setLocalFetch(enabled: boolean): Promise<void> {
  if (!siteId.value) return
  await browser.updateSitePermissions(siteId.value, 'local', { localFetch: enabled })
}

async function setMedia(kind: 'camera' | 'microphone', enabled: boolean): Promise<void> {
  if (!siteId.value) return
  await browser.updateSitePermissions(siteId.value, siteKind.value, { [kind]: enabled ? 'allow' : 'block' })
}

async function addOrigin(): Promise<void> {
  if (!siteId.value) return
  originError.value = ''
  const res = await browser.addAllowedOrigin(siteId.value, newOrigin.value)
  if (!res.ok) {
    originError.value = t('apps.browser.externalOriginInvalid')
    return
  }
  newOrigin.value = ''
}

async function removeOrigin(origin: string): Promise<void> {
  if (!siteId.value) return
  await browser.removeAllowedOrigin(siteId.value, origin)
}

async function handleClearSiteData(): Promise<void> {
  if (!siteId.value || siteKind.value !== 'local') return
  const ok = await dialog.confirm({
    title: t('apps.browser.clearSiteData'),
    description: t('apps.browser.clearSiteDataConfirm'),
    destructive: true
  })
  if (!ok) return
  const cleared = await browser.clearSiteData(desktop, siteId.value)
  if (cleared) {
    notify(t('apps.browser.siteDataCleared'), { type: 'success' })
    await refreshUsage()
  }
}

async function handleResetPermissions(): Promise<void> {
  if (!siteId.value) return
  await browser.resetSitePermissions(siteId.value)
  notify(t('apps.browser.permissionsReset'), { type: 'info' })
}

async function saveProject(): Promise<void> {
  if (props.tab.kind !== 'local' || !props.tab.localRoot) return
  await browser.registerProject({
    name: projectName.value,
    rootRef: props.tab.localRoot,
    entryPage: props.tab.localPage || '/index.html',
    mode: props.tab.localMode || 'static',
    liveReload: props.tab.liveReload ?? true
  })
  notify(t('apps.browser.projectSaved'), { type: 'success' })
}

async function unregisterProject(): Promise<void> {
  if (!project.value) return
  await browser.removeProject(project.value.id)
}
</script>

<template>
  <div
    v-if="siteId && permissions"
    class="site-info-panel"
  >
    <div class="panel-header">
      <div class="flex items-center gap-2 min-w-0">
        <UIcon
          :name="siteKind === 'local' ? 'i-lucide-folder-code' : 'i-lucide-globe'"
          class="size-4 text-primary shrink-0"
        />
        <span class="font-semibold truncate">{{ t('apps.browser.siteInfo') }}</span>
        <UBadge
          size="xs"
          :color="siteKind === 'local' ? 'primary' : 'neutral'"
          variant="subtle"
        >
          {{ siteKind === 'local' ? t('apps.browser.siteTypeLocal') : t('apps.browser.siteTypeExternal') }}
        </UBadge>
      </div>
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-lucide-x"
        @click="emit('close')"
      />
    </div>

    <div class="panel-body">
      <div class="meta-row">
        <span class="meta-label">{{ t('apps.browser.siteId') }}</span>
        <code class="meta-code">{{ siteId }}</code>
      </div>

      <!-- ローカルサイト設定（ルート・静的/SPA・ライブリロード・プロジェクト登録） -->
      <template v-if="siteKind === 'local' && tab.localRoot">
        <div class="section-block">
          <div class="row-between">
            <span class="section-label">{{ t('apps.browser.rootFolder') }}</span>
            <UButton
              size="xs"
              variant="outline"
              color="neutral"
              icon="i-lucide-folder-open"
              :label="t('apps.browser.changeRootFolder')"
              @click="emit('changeRoot')"
            />
          </div>
          <code class="meta-code">{{ tab.localRoot.mountId }}:{{ tab.localRoot.path }}</code>

          <div class="row-between mt-2">
            <span class="section-label">{{ t('apps.browser.deliveryMode') }}</span>
            <div class="flex gap-1">
              <UButton
                size="xs"
                :variant="(tab.localMode || 'static') === 'static' ? 'solid' : 'outline'"
                :color="(tab.localMode || 'static') === 'static' ? 'primary' : 'neutral'"
                :label="t('apps.browser.modeStatic')"
                @click="emit('changeMode', 'static')"
              />
              <UButton
                size="xs"
                :variant="tab.localMode === 'spa' ? 'solid' : 'outline'"
                :color="tab.localMode === 'spa' ? 'primary' : 'neutral'"
                :label="t('apps.browser.modeSpa')"
                @click="emit('changeMode', 'spa')"
              />
            </div>
          </div>

          <div class="row-between mt-2">
            <span class="section-label">{{ t('apps.browser.liveReload') }}</span>
            <USwitch
              :model-value="tab.liveReload ?? true"
              size="sm"
              @update:model-value="emit('toggleLiveReload', $event)"
            />
          </div>
          <p class="hint-text">
            {{ t('apps.browser.liveReloadHint') }}
          </p>

          <!-- 任意のプロジェクト登録 -->
          <div class="project-row mt-2">
            <UInput
              v-model="projectName"
              size="xs"
              :placeholder="t('apps.browser.projectName')"
              class="flex-1"
            />
            <UButton
              size="xs"
              color="primary"
              variant="soft"
              :label="project ? t('apps.browser.settingsSave') : t('apps.browser.projectRegister')"
              @click="saveProject"
            />
            <UButton
              v-if="project"
              size="xs"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              :aria-label="t('apps.browser.projectUnregister')"
              @click="unregisterProject"
            />
          </div>
        </div>
      </template>

      <!-- 権限管理（4 状態区別） -->
      <div class="section-block">
        <h4 class="section-title">
          {{ t('apps.browser.permissions') }}
        </h4>

        <div class="row-between">
          <span>{{ t('apps.browser.permJavascript') }}</span>
          <USwitch
            :model-value="permissions.javascript"
            size="sm"
            @update:model-value="setJs"
          />
        </div>

        <div
          v-if="siteKind === 'local'"
          class="row-between"
        >
          <span>{{ t('apps.browser.permLocalFetch') }}</span>
          <USwitch
            :model-value="permissions.localFetch"
            size="sm"
            @update:model-value="setLocalFetch"
          />
        </div>

        <template v-if="siteKind === 'external'">
          <div class="row-between">
            <span>{{ t('apps.browser.permCamera') }}</span>
            <USwitch
              :model-value="permissions.camera === 'allow'"
              size="sm"
              @update:model-value="setMedia('camera', $event)"
            />
          </div>
          <div class="row-between">
            <span>{{ t('apps.browser.permMicrophone') }}</span>
            <USwitch
              :model-value="permissions.microphone === 'allow'"
              size="sm"
              @update:model-value="setMedia('microphone', $event)"
            />
          </div>
          <p class="hint-text">
            {{ t('apps.browser.permExternalMediaNote') }}
          </p>
        </template>
        <p
          v-else
          class="hint-text"
        >
          {{ t('apps.browser.permOpaqueMediaNote') }}
        </p>

        <!-- 4 状態サマリー表示 -->
        <div class="summary-list">
          <div
            v-for="item in summaries"
            :key="item.key"
            class="summary-row"
          >
            <div class="min-w-0">
              <div class="text-xs font-medium">
                {{ localized(item.label) }}
              </div>
              <div
                v-if="item.detail"
                class="hint-text"
              >
                {{ localized(item.detail) }}
              </div>
            </div>
            <UBadge
              size="xs"
              :color="statusBadge(item.status).color"
              variant="subtle"
              class="shrink-0"
            >
              {{ statusBadge(item.status).label }}
            </UBadge>
          </div>
        </div>
      </div>

      <!-- 外部通信許可オリジン（ローカルサイトのみ） -->
      <div
        v-if="siteKind === 'local'"
        class="section-block"
      >
        <h4 class="section-title">
          {{ t('apps.browser.externalOrigins') }}
        </h4>
        <p class="hint-text">
          {{ t('apps.browser.externalOriginsHint') }}
        </p>
        <div class="origin-form">
          <UInput
            v-model="newOrigin"
            size="xs"
            :placeholder="t('apps.browser.externalOriginPlaceholder')"
            class="flex-1"
            @keydown.enter.prevent="addOrigin"
          />
          <UButton
            size="xs"
            color="primary"
            variant="soft"
            :label="t('apps.browser.externalOriginAdd')"
            @click="addOrigin"
          />
        </div>
        <p
          v-if="originError"
          class="text-xs text-error"
        >
          {{ originError }}
        </p>
        <div
          v-if="permissions.allowedOrigins.length > 0"
          class="origin-list"
        >
          <div
            v-for="origin in permissions.allowedOrigins"
            :key="origin"
            class="origin-chip"
          >
            <code class="text-xs truncate">{{ origin }}</code>
            <UButton
              size="xs"
              variant="ghost"
              color="error"
              icon="i-lucide-x"
              @click="removeOrigin(origin)"
            />
          </div>
        </div>
        <p
          v-else
          class="hint-text"
        >
          {{ t('apps.browser.externalOriginsEmpty') }}
        </p>
      </div>

      <!-- サイト永続データ -->
      <div class="section-block">
        <div class="row-between">
          <h4 class="section-title">
            {{ t('apps.browser.siteData') }}
          </h4>
          <span
            v-if="siteKind === 'local' && storageBytes !== null"
            class="text-xs font-mono"
          >
            {{ formatFileSize(storageBytes) }}
          </span>
        </div>
        <p class="hint-text">
          {{ siteKind === 'local' ? t('apps.browser.siteDataSharedNote') : t('apps.browser.siteDataExternalNote') }}
        </p>
        <div class="flex flex-wrap gap-2 mt-2">
          <UButton
            v-if="siteKind === 'local'"
            size="xs"
            color="error"
            variant="soft"
            icon="i-lucide-trash-2"
            :label="t('apps.browser.clearSiteData')"
            @click="handleClearSiteData"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-rotate-ccw"
            :label="t('apps.browser.resetPermissions')"
            @click="handleResetPermissions"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.site-info-panel {
  position: absolute;
  top: 0.25rem;
  left: 0.5rem;
  z-index: 35;
  width: min(24rem, calc(100% - 1rem));
  max-height: calc(100% - 1rem);
  display: flex;
  flex-direction: column;
  background: var(--ui-bg-elevated);
  border: 1px solid var(--ui-border);
  border-radius: 0.75rem;
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.28);
  overflow: hidden;
  font-size: 0.8125rem;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.625rem 0.75rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg);
}

.panel-body {
  padding: 0.75rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.meta-row {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.meta-label,
.section-label {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--ui-text-muted);
}

.meta-code {
  font-size: 0.7rem;
  padding: 0.25rem 0.375rem;
  border-radius: 0.375rem;
  background: var(--ui-bg);
  border: 1px solid var(--ui-border);
  word-break: break-all;
}

.section-block {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  padding-top: 0.625rem;
  border-top: 1px solid var(--ui-border);
}

.section-title {
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 600;
}

.row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.hint-text {
  margin: 0;
  font-size: 0.7rem;
  color: var(--ui-text-muted);
  line-height: 1.4;
}

.project-row,
.origin-form {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.summary-list,
.origin-list {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  margin-top: 0.25rem;
}

.summary-row,
.origin-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.25rem 0.375rem;
  border-radius: 0.375rem;
  background: var(--ui-bg);
  border: 1px solid var(--ui-border);
}
</style>
