<script setup lang="ts">
import IsolatedHtmlPreview from '#layers/txunos-core/app/components/IsolatedHtmlPreview.vue'
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import { joinFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { useBrowserStore } from '../../stores/browser'
import type { VirtualSiteMode } from '../../types/runtime'
import { formatVirtualLocalUrl, makeLocalSiteId } from '../../utils/address'
import { buildDoubleNestedSandboxSrcdoc } from '../../runtime/sandbox-document'
import { SandboxBridgeController } from '../../runtime/sandbox-bridge'
import type { BuiltPagePayload } from '../../runtime/virtual-server'

const props = defineProps<{
  windowId: string
  tabId: string
  rootRef: FileRef
  pagePath: string
  query?: string
  hash?: string
  mode: VirtualSiteMode
  revision: number
  visible: boolean
  suspended?: boolean
  lazy?: boolean
  forceSingleHtml?: boolean
  deviceWidth?: number | null
  deviceHeight?: number | null
  isWebApp?: boolean
}>()

const emit = defineEmits<{
  title: [title: string]
  navigateLocal: [payload: { path: string, query: string, hash: string }]
  navigateExternal: [url: string]
  historyChange: [payload: { mode: 'push' | 'replace', path: string, query: string, hash: string }]
  loadingChange: [loading: boolean]
  activity: [active: boolean]
  resume: []
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const fs = useFileSystem()
const fileDialog = useFileDialog(props.windowId)

const siteId = computed(() => makeLocalSiteId(props.rootRef.mountId, props.rootRef.path))
const permissions = computed(() => browser.getPermissions(siteId.value, 'local'))
const permissionGen = computed(() => browser.getPermissionGeneration(siteId.value))
const mountInfo = computed(() => fs.mounts.value.find(m => m.id === props.rootRef.mountId))

const frameRef = ref<HTMLIFrameElement | null>(null)
const srcdoc = shallowRef<string | undefined>()
const singleHtmlDoc = shallowRef<string | undefined>()
const usingFallback = ref(false)
const loadError = ref<string | null>(null)
const needsMountAuth = ref(false)
const frameKey = ref(0)

let activePayload: BuiltPagePayload | null = null
let activeBridge: SandboxBridgeController | null = null
let activeSessionId: string | null = null
let unregisterRuntime: (() => void) | null = null
let renderCounter = 0
let suppressedReloadKey: string | null = null
let lastLoadSignature = ''

function canRunVirtualSandbox(): boolean {
  if (props.forceSingleHtml || browser.settings.preferSingleHtmlFallback) return false
  if (typeof DOMParser === 'undefined' || typeof MessageChannel === 'undefined' || typeof Blob === 'undefined') return false
  return true
}

function teardownRuntime(): void {
  activeBridge?.dispose()
  activeBridge = null
  if (activeSessionId) {
    browser.getVirtualServer().revokeSession(activeSessionId)
    activeSessionId = null
  }
  unregisterRuntime?.()
  unregisterRuntime = null
  activePayload = null
}

async function authorizeMount(): Promise<void> {
  if (!mountInfo.value) return
  try {
    const result = await fs.refreshPermission(mountInfo.value.id)
    if (result === 'granted') {
      needsMountAuth.value = false
      await loadSite()
    }
  } catch {
    needsMountAuth.value = true
  }
}

async function loadSite(): Promise<void> {
  const token = ++renderCounter
  teardownRuntime()
  srcdoc.value = undefined
  singleHtmlDoc.value = undefined
  usingFallback.value = false
  loadError.value = null
  needsMountAuth.value = false

  if (props.suspended || props.lazy) {
    emit('loadingChange', false)
    return
  }

  if (browser.isSiteResetting(siteId.value)) {
    loadError.value = t('apps.browser.siteDataResetBlocked')
    emit('loadingChange', false)
    return
  }

  if (!fs.isRestored.value) {
    await fs.restoreMounts().catch(() => {})
    if (token !== renderCounter) return
  }

  const mount = fs.mounts.value.find(m => m.id === props.rootRef.mountId)
  if (!mount) {
    loadError.value = t('apps.browser.previewFailed')
    emit('loadingChange', false)
    return
  }
  if (mount.kind === 'external' && !mount.available) {
    needsMountAuth.value = true
    emit('loadingChange', false)
    return
  }

  emit('loadingChange', true)

  // Q21: 仮想配信が利用できない環境または明示フォールバック時は、検証済み単一 HTML プレビューへフォールバック
  if (!canRunVirtualSandbox()) {
    try {
      const targetPath = props.pagePath === '/' ? '/index.html' : props.pagePath
      const absPath = joinFsPath(props.rootRef.path, targetPath)
      const html = await fs.readTextFile({ mountId: props.rootRef.mountId, path: absPath })
      if (token !== renderCounter) return
      usingFallback.value = true
      singleHtmlDoc.value = html
      frameKey.value++
    } catch {
      if (token !== renderCounter) return
      loadError.value = t('apps.browser.previewFailed')
    } finally {
      if (token === renderCounter) emit('loadingChange', false)
    }
    return
  }

  // 安全隔離（iframe sandbox 属性）の前提確認。満たせない場合は実行拒否
  if (typeof document === 'undefined' || !('sandbox' in document.createElement('iframe'))) {
    loadError.value = t('apps.browser.isolationRefused')
    emit('loadingChange', false)
    return
  }

  const generation = permissionGen.value
  const perm = permissions.value
  const virtualServer = browser.getVirtualServer()
  const session = virtualServer.createSession({
    siteId: siteId.value,
    rootRef: props.rootRef,
    entryPage: props.pagePath === '/' ? '/index.html' : props.pagePath,
    mode: props.mode,
    permissionGeneration: generation
  })
  activeSessionId = session.sessionId

  unregisterRuntime = browser.registerActiveRuntime({
    id: `${props.windowId}:${props.tabId}:${session.sessionId}`,
    siteId: siteId.value,
    kind: props.isWebApp ? 'web-app' : 'browser-tab',
    windowId: props.windowId,
    stop: async () => {
      teardownRuntime()
      srcdoc.value = undefined
      singleHtmlDoc.value = undefined
      return true
    }
  })

  try {
    const payload = await virtualServer.buildPagePayload(
      session.sessionId,
      generation,
      props.pagePath || '/',
      perm
    )
    if (token !== renderCounter) {
      teardownRuntime()
      return
    }
    activePayload = payload
    if (payload.title) emit('title', payload.title)

    const virtualUrl = formatVirtualLocalUrl(props.rootRef, props.pagePath, props.query, props.hash)
    const docHtml = buildDoubleNestedSandboxSrcdoc(payload, {
      sessionId: session.sessionId,
      generation,
      siteId: siteId.value,
      virtualUrl,
      pathname: props.pagePath || '/',
      search: props.query ?? '',
      hash: props.hash ?? '',
      permissions: perm
    })

    if (perm.javascript) {
      activeBridge = new SandboxBridgeController(
        virtualServer,
        session.sessionId,
        generation,
        siteId.value,
        fileDialog,
        {
          readFileBlob: ref => fs.readFileBlob(ref),
          writeFile: (ref, content, options) => fs.writeFile(ref, content, options)
        },
        {
          getPermissions: () => browser.getPermissions(siteId.value, 'local'),
          getCurrentGeneration: () => browser.getPermissionGeneration(siteId.value),
          onTitle: title => emit('title', title),
          onNavigateLocal: (path, query, hash) => emit('navigateLocal', { path, query, hash }),
          onNavigateExternal: url => emit('navigateExternal', url),
          onHistoryChange: (mode, path, query, hash) => {
            suppressedReloadKey = `${path}|${query}`
            emit('historyChange', { mode, path, query, hash })
          },
          onActivity: active => emit('activity', active),
          onConsole: (entry) => {
            if (props.visible) browser.appendConsoleLog(props.tabId, entry)
          },
          onNetwork: (entry) => {
            if (props.visible) browser.appendNetworkLog(props.tabId, entry)
          },
          onReady: (title) => {
            if (title) emit('title', title)
            emit('loadingChange', false)
          },
          onSiteStorageMutated: (mutatedSiteId) => {
            void browser.noteSiteStorageUsed(mutatedSiteId)
          }
        }
      )
    } else {
      emit('loadingChange', false)
    }

    srcdoc.value = docHtml
    frameKey.value++
  } catch (error) {
    if (token !== renderCounter) return
    teardownRuntime()
    loadError.value = error instanceof Error ? error.message : t('apps.browser.previewFailed')
    emit('loadingChange', false)
  }
}

function onOuterIframeLoad(): void {
  if (!activeBridge || !activePayload || !frameRef.value) {
    emit('loadingChange', false)
    return
  }
  activeBridge.attach(frameRef.value, activePayload)
}

const viewportStyle = computed(() => {
  if (!props.deviceWidth && !props.deviceHeight) return undefined
  return {
    width: props.deviceWidth ? `${props.deviceWidth}px` : '100%',
    height: props.deviceHeight ? `${props.deviceHeight}px` : '100%',
    maxWidth: '100%',
    maxHeight: '100%'
  }
})

watch(
  [
    () => props.rootRef.mountId,
    () => props.rootRef.path,
    () => props.pagePath,
    () => props.query,
    () => props.mode,
    () => props.revision,
    () => props.suspended,
    () => props.lazy,
    () => props.forceSingleHtml,
    () => browser.settings.preferSingleHtmlFallback,
    permissionGen
  ],
  () => {
    const baseSig = [
      props.rootRef.mountId,
      props.rootRef.path,
      props.mode,
      props.revision,
      props.suspended,
      props.lazy,
      props.forceSingleHtml,
      browser.settings.preferSingleHtmlFallback,
      permissionGen.value
    ].join('|')
    const currentPathKey = `${props.pagePath}|${props.query ?? ''}`
    if (suppressedReloadKey !== null && suppressedReloadKey === currentPathKey && baseSig === lastLoadSignature) {
      suppressedReloadKey = null
      return
    }
    suppressedReloadKey = null
    lastLoadSignature = baseSig
    void loadSite()
  },
  { immediate: true }
)

onBeforeUnmount(teardownRuntime)
</script>

<template>
  <div class="local-frame-root">
    <!-- 休止／遅延ロード状態 -->
    <div
      v-if="suspended || lazy"
      class="state-screen"
    >
      <UIcon
        name="i-lucide-moon"
        class="size-8 text-muted"
      />
      <p class="state-title">
        {{ t('apps.browser.suspendedTitle') }}
      </p>
      <p class="state-desc">
        {{ t('apps.browser.suspendedDesc') }}
      </p>
      <UButton
        size="sm"
        icon="i-lucide-play"
        :label="t('apps.browser.resumeTab')"
        @click="emit('resume')"
      />
    </div>

    <!-- 外部ドライブ権限要求 -->
    <div
      v-else-if="needsMountAuth"
      class="state-screen"
    >
      <UIcon
        name="i-lucide-hard-drive"
        class="size-8 text-warning"
      />
      <p class="state-title">
        {{ t('apps.browser.mountPermissionNeeded') }}
      </p>
      <UButton
        size="sm"
        color="warning"
        icon="i-lucide-shield-check"
        :label="t('apps.browser.mountRequestPermission')"
        @click="authorizeMount"
      />
    </div>

    <!-- エラー／隔離拒否 -->
    <div
      v-else-if="loadError"
      class="state-screen"
    >
      <UAlert
        color="error"
        variant="soft"
        icon="i-lucide-shield-alert"
        :description="loadError"
        class="max-w-md"
      />
      <UButton
        size="sm"
        variant="outline"
        icon="i-lucide-refresh-cw"
        :label="t('apps.browser.externalRetry')"
        @click="loadSite"
      />
    </div>

    <!-- Q21 単一 HTML フォールバック -->
    <template v-else-if="usingFallback && singleHtmlDoc !== undefined">
      <div class="fallback-bar">
        <UIcon
          name="i-lucide-triangle-alert"
          class="size-4 shrink-0 text-warning"
        />
        <span>{{ t('apps.browser.fallbackBanner') }}</span>
      </div>
      <div
        class="viewport-stage"
        :class="{ 'is-device-preview': Boolean(viewportStyle) }"
      >
        <IsolatedHtmlPreview
          :html="singleHtmlDoc"
          :revision="frameKey"
          :allow-scripts="permissions.javascript"
          :title="t('apps.browser.localPreview', { name: pagePath })"
          class="sandbox-iframe"
          :style="viewportStyle"
        />
      </div>
    </template>

    <!-- 二重ネスト Opaque-Origin サンドボックス -->
    <div
      v-else-if="srcdoc !== undefined"
      class="viewport-stage"
      :class="{ 'is-device-preview': Boolean(viewportStyle) }"
    >
      <iframe
        ref="frameRef"
        :key="frameKey"
        class="sandbox-iframe"
        :style="viewportStyle"
        :srcdoc="srcdoc"
        :sandbox="permissions.javascript ? 'allow-scripts' : ''"
        allow="camera 'none'; microphone 'none'; geolocation 'none'"
        referrerpolicy="no-referrer"
        :title="t('apps.browser.localPreview', { name: pagePath })"
        @load="onOuterIframeLoad"
      />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.local-frame-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--ui-bg);
}

.fallback-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.75rem;
  font-size: 0.75rem;
  background: color-mix(in srgb, var(--color-amber-500) 12%, var(--ui-bg-elevated));
  border-bottom: 1px solid var(--ui-border);
  color: var(--ui-text);
}

.viewport-stage {
  flex: 1 1 0%;
  min-height: 0;
  width: 100%;
  display: flex;
  align-items: stretch;
  justify-content: center;
  overflow: auto;

  &.is-device-preview {
    padding: 0.75rem;
    background: var(--ui-bg-muted);

    .sandbox-iframe {
      border: 1px solid var(--ui-border);
      border-radius: 0.5rem;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
      background: white;
    }
  }
}

.sandbox-iframe {
  width: 100%;
  height: 100%;
  border: none;
  display: block;
  background: white;
}

.state-screen {
  flex: 1 1 0%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 1.5rem;
  text-align: center;
}

.state-title {
  font-size: 0.9375rem;
  font-weight: 600;
  margin: 0;
}

.state-desc {
  font-size: 0.8125rem;
  color: var(--ui-text-muted);
  margin: 0;
  max-width: 28rem;
}
</style>
