<script setup lang="ts">
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import { joinFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import type { BrowserTab } from '../../types/browser'
import type { VirtualSiteMode } from '../../types/runtime'
import type { SiteId, SiteKind, WebAppRecord } from '../../types/site'
import { useBrowserStore } from '../../stores/browser'
import { defaultScopeForSite, makeExternalSiteId, makeLocalSiteId } from '../../utils/address'
import { extractHtmlMetadata, normalizeWebAppScope, parseWebAppManifest, validateIconDataUrl, validateThemeColor } from '../../utils/manifest'
import { resolveWithinRoot } from '../../utils/path-security'

const props = defineProps<{
  tab?: BrowserTab
  editingRecord?: WebAppRecord | null
}>()

const emit = defineEmits<{
  close: []
  saved: [record: WebAppRecord]
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const desktop = useDesktopStore()
const fs = useFileSystem()
const { notify } = useDesktopNotification()

const ICON_CHOICES = [
  'i-lucide-app-window',
  'i-lucide-globe',
  'i-lucide-code-2',
  'i-lucide-notebook-pen',
  'i-lucide-check-square',
  'i-lucide-sparkles',
  'i-lucide-terminal',
  'i-lucide-music',
  'i-lucide-gamepad-2',
  'i-lucide-rocket'
]

const kind = computed<SiteKind>(() => {
  if (props.editingRecord) return props.editingRecord.kind
  return props.tab?.kind === 'local' ? 'local' : 'external'
})

const rootRef = computed<FileRef | undefined>(() => props.editingRecord?.rootRef ?? props.tab?.localRoot)

const siteId = computed<SiteId | null>(() => {
  if (props.editingRecord) return props.editingRecord.siteId
  if (kind.value === 'local' && rootRef.value) return makeLocalSiteId(rootRef.value.mountId, rootRef.value.path)
  if (props.tab?.kind === 'web') return makeExternalSiteId(props.tab.url)
  return null
})

const existingRecord = computed(() =>
  props.editingRecord ?? (siteId.value ? browser.findWebAppBySiteId(siteId.value) : undefined)
)

const name = ref('')
const description = ref('')
const startUrl = ref('')
const scope = ref('')
const themeColor = ref('')
const icon = ref('i-lucide-app-window')
const iconUrl = ref<string | undefined>()
const mode = ref<VirtualSiteMode>('static')
const pinToTaskbar = ref(true)
const manifestStatus = ref('')
const fetchingManifest = ref(false)

function initForm(): void {
  if (existingRecord.value) {
    name.value = existingRecord.value.name
    description.value = existingRecord.value.description
    startUrl.value = existingRecord.value.startUrl
    scope.value = existingRecord.value.scope
    themeColor.value = existingRecord.value.themeColor ?? ''
    icon.value = existingRecord.value.icon || 'i-lucide-app-window'
    iconUrl.value = existingRecord.value.iconUrl
    mode.value = existingRecord.value.mode ?? 'static'
    pinToTaskbar.value = desktop.pinnedAppIds.includes(`webapp:${existingRecord.value.id}`)
    return
  }
  if (kind.value === 'local' && props.tab?.localRoot) {
    name.value = props.tab.title || 'Local Web App'
    description.value = ''
    startUrl.value = props.tab.localPage || '/index.html'
    scope.value = '/'
    themeColor.value = ''
    icon.value = 'i-lucide-app-window'
    iconUrl.value = undefined
    mode.value = props.tab.localMode || 'static'
    pinToTaskbar.value = true
  } else if (props.tab?.kind === 'web') {
    name.value = props.tab.title || props.tab.url
    description.value = ''
    startUrl.value = props.tab.url
    scope.value = defaultScopeForSite('external', props.tab.url)
    themeColor.value = ''
    icon.value = 'i-lucide-globe'
    iconUrl.value = undefined
    pinToTaskbar.value = true
  }
}

async function blobToSafeDataUrl(blob: Blob): Promise<string | undefined> {
  if (blob.size > 180 * 1024) return undefined
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  const mime = blob.type || 'image/png'
  return validateIconDataUrl(`data:${mime};base64,${btoa(binary)}`)
}

async function fetchMetadata(): Promise<void> {
  fetchingManifest.value = true
  manifestStatus.value = ''
  try {
    if (kind.value === 'local' && rootRef.value) {
      const entry = startUrl.value || '/index.html'
      const absHtml = joinFsPath(rootRef.value.path, entry)
      const html = await fs.readTextFile({ mountId: rootRef.value.mountId, path: absHtml }).catch(() => '')
      const htmlMeta = extractHtmlMetadata(html)
      let manifestMeta: ReturnType<typeof parseWebAppManifest> | null = null
      const candidates = [
        htmlMeta.manifestHref,
        '/manifest.webmanifest',
        '/manifest.json'
      ].filter((c): c is string => Boolean(c))

      let manifestPath = '/manifest.webmanifest'
      for (const candidate of candidates) {
        const resolved = resolveWithinRoot(rootRef.value.path, candidate, entry)
        if (!resolved) continue
        const text = await fs.readTextFile({ mountId: rootRef.value.mountId, path: resolved.absolutePath }).catch(() => null)
        if (text) {
          try {
            manifestMeta = parseWebAppManifest(text, {
              kind: 'local',
              manifestPathOrUrl: resolved.relativePath,
              fallbackStartUrl: entry,
              rootPath: rootRef.value.path
            })
            manifestPath = resolved.relativePath
            break
          } catch {
            // 破損 JSON は無視して次候補へ
          }
        }
      }

      const mergedName = manifestMeta?.name || htmlMeta.name
      const mergedDesc = manifestMeta?.description || htmlMeta.description
      const mergedTheme = manifestMeta?.themeColor || htmlMeta.themeColor
      if (mergedName) name.value = mergedName
      if (mergedDesc) description.value = mergedDesc
      if (mergedTheme) themeColor.value = mergedTheme
      if (manifestMeta?.startUrl) startUrl.value = manifestMeta.startUrl
      if (manifestMeta?.scope) scope.value = manifestMeta.scope

      const iconRef = manifestMeta?.iconHref || htmlMeta.iconHref
      if (iconRef) {
        const baseForIcon = manifestMeta?.iconHref ? manifestPath : entry
        const resolvedIcon = resolveWithinRoot(rootRef.value.path, iconRef, baseForIcon)
        if (resolvedIcon) {
          const blob = await fs.readFileBlob({ mountId: rootRef.value.mountId, path: resolvedIcon.absolutePath }).catch(() => null)
          if (blob) iconUrl.value = await blobToSafeDataUrl(blob)
        }
      }
      manifestStatus.value = manifestMeta || htmlMeta.name
        ? t('apps.browser.webAppManifestLoaded')
        : t('apps.browser.webAppManifestFallback')
    } else if (kind.value === 'external' && startUrl.value) {
      // 外部サイトは CORS が許可された場合のみベストエフォートで取得し、失敗しても手動登録可能
      try {
        const res = await fetch(startUrl.value, { mode: 'cors', credentials: 'omit' })
        if (!res.ok) throw new Error('HTTP error')
        const html = await res.text()
        const meta = extractHtmlMetadata(html)
        if (meta.name) name.value = meta.name
        if (meta.description) description.value = meta.description
        if (meta.themeColor) themeColor.value = meta.themeColor
        if (meta.manifestHref) {
          const mUrl = new URL(meta.manifestHref, startUrl.value).href
          const mRes = await fetch(mUrl, { mode: 'cors', credentials: 'omit' })
          if (mRes.ok) {
            const parsed = parseWebAppManifest(await mRes.text(), {
              kind: 'external',
              manifestPathOrUrl: mUrl,
              fallbackStartUrl: startUrl.value
            })
            if (parsed.name) name.value = parsed.name
            if (parsed.description) description.value = parsed.description
            if (parsed.themeColor) themeColor.value = parsed.themeColor
            if (parsed.startUrl) startUrl.value = parsed.startUrl
            if (parsed.scope) scope.value = parsed.scope
          }
        }
        manifestStatus.value = t('apps.browser.webAppManifestLoaded')
      } catch {
        manifestStatus.value = t('apps.browser.webAppManifestFallback')
      }
    }
  } finally {
    fetchingManifest.value = false
  }
}

async function save(): Promise<void> {
  if (!siteId.value) return
  const normalizedStart = kind.value === 'local'
    ? (startUrl.value.trim().startsWith('/') ? startUrl.value.trim() : `/${startUrl.value.trim() || 'index.html'}`)
    : startUrl.value.trim()
  const normalizedScope = normalizeWebAppScope(kind.value, scope.value, normalizedStart)
  const { record } = await browser.registerWebApp({
    id: existingRecord.value?.id,
    kind: kind.value,
    siteId: siteId.value,
    name: name.value,
    description: description.value,
    icon: icon.value,
    iconUrl: iconUrl.value,
    themeColor: validateThemeColor(themeColor.value),
    startUrl: normalizedStart,
    scope: normalizedScope,
    rootRef: rootRef.value,
    mode: kind.value === 'local' ? mode.value : undefined,
    pinToTaskbar: pinToTaskbar.value
  })
  notify(t('apps.browser.webAppSaved'), { type: 'success' })
  emit('saved', record)
  emit('close')
}

onMounted(() => {
  initForm()
  if (!existingRecord.value) {
    void fetchMetadata()
  }
})
</script>

<template>
  <div
    class="dialog-backdrop"
    @click.self="emit('close')"
  >
    <div
      class="webapp-dialog"
      role="dialog"
      aria-modal="true"
    >
      <div class="dialog-header">
        <div class="flex items-center gap-2">
          <UIcon
            name="i-lucide-app-window"
            class="size-4 text-primary"
          />
          <h3 class="text-sm font-semibold m-0">
            {{ t('apps.browser.webAppTitle') }}
          </h3>
        </div>
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-x"
          @click="emit('close')"
        />
      </div>

      <div class="dialog-body">
        <UAlert
          color="info"
          variant="soft"
          icon="i-lucide-info"
          :description="t('apps.browser.webAppNotPwaNote')"
        />
        <UAlert
          v-if="existingRecord"
          color="warning"
          variant="soft"
          icon="i-lucide-refresh-cw"
          :description="t('apps.browser.webAppDuplicateNote')"
        />

        <div class="flex items-center justify-between gap-2">
          <span class="text-xs text-muted">{{ manifestStatus }}</span>
          <UButton
            size="xs"
            variant="outline"
            color="neutral"
            icon="i-lucide-file-json"
            :loading="fetchingManifest"
            :label="t('apps.browser.webAppFetchManifest')"
            @click="fetchMetadata"
          />
        </div>

        <label class="field">
          <span>{{ t('apps.browser.webAppName') }}</span>
          <UInput
            v-model="name"
            size="sm"
          />
        </label>

        <label class="field">
          <span>{{ t('apps.browser.webAppDescription') }}</span>
          <UInput
            v-model="description"
            size="sm"
          />
        </label>

        <label class="field">
          <span>{{ t('apps.browser.webAppStartUrl') }}</span>
          <UInput
            v-model="startUrl"
            size="sm"
          />
        </label>

        <label class="field">
          <span>{{ t('apps.browser.webAppScope') }}</span>
          <UInput
            v-model="scope"
            size="sm"
          />
        </label>

        <div class="grid grid-cols-2 gap-2">
          <label class="field">
            <span>{{ t('apps.browser.webAppThemeColor') }}</span>
            <UInput
              v-model="themeColor"
              size="sm"
              placeholder="#0ea5e9"
            />
          </label>
          <div
            v-if="kind === 'local'"
            class="field"
          >
            <span>{{ t('apps.browser.deliveryMode') }}</span>
            <div class="flex gap-1">
              <UButton
                size="xs"
                :variant="mode === 'static' ? 'solid' : 'outline'"
                :color="mode === 'static' ? 'primary' : 'neutral'"
                :label="t('apps.browser.modeStatic')"
                @click="mode = 'static'"
              />
              <UButton
                size="xs"
                :variant="mode === 'spa' ? 'solid' : 'outline'"
                :color="mode === 'spa' ? 'primary' : 'neutral'"
                :label="t('apps.browser.modeSpa')"
                @click="mode = 'spa'"
              />
            </div>
          </div>
        </div>

        <div class="field">
          <span>{{ t('apps.browser.webAppIcon') }}</span>
          <div class="flex flex-wrap items-center gap-1.5">
            <img
              v-if="iconUrl"
              :src="iconUrl"
              alt="icon"
              class="size-7 rounded border object-cover"
            >
            <UButton
              v-if="iconUrl"
              size="xs"
              variant="ghost"
              color="error"
              icon="i-lucide-x"
              @click="iconUrl = undefined"
            />
            <UButton
              v-for="ic in ICON_CHOICES"
              :key="ic"
              size="xs"
              :variant="!iconUrl && icon === ic ? 'soft' : 'ghost'"
              :color="!iconUrl && icon === ic ? 'primary' : 'neutral'"
              :icon="ic"
              @click="icon = ic; iconUrl = undefined"
            />
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 pt-1">
          <span class="text-xs">{{ t('apps.browser.webAppPinTaskbar') }}</span>
          <USwitch
            v-model="pinToTaskbar"
            size="sm"
          />
        </div>
      </div>

      <div class="dialog-footer">
        <UButton
          size="sm"
          variant="ghost"
          color="neutral"
          :label="t('core.desktop.dialog.cancel')"
          @click="emit('close')"
        />
        <UButton
          size="sm"
          color="primary"
          :disabled="!name.trim() || !startUrl.trim()"
          :label="t('apps.browser.settingsSave')"
          @click="save"
        />
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.dialog-backdrop {
  position: absolute;
  inset: 0;
  z-index: 45;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.75rem;
}

.webapp-dialog {
  width: min(28rem, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--ui-bg-elevated);
  border: 1px solid var(--ui-border);
  border-radius: 0.75rem;
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.35);
  overflow: hidden;
}

.dialog-header,
.dialog-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.625rem 0.875rem;
  background: var(--ui-bg);
}

.dialog-header {
  border-bottom: 1px solid var(--ui-border);
}

.dialog-footer {
  border-top: 1px solid var(--ui-border);
  justify-content: flex-end;
}

.dialog-body {
  padding: 0.875rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: var(--ui-text-muted);
}
</style>
