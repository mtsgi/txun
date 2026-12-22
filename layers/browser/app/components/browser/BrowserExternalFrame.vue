<script setup lang="ts">
import { useBrowserStore } from '../../stores/browser'
import { isSameAsHostOrigin, makeExternalSiteId } from '../../utils/address'

const props = defineProps<{
  url: string
  title: string
  revision: number
  suspended?: boolean
  lazy?: boolean
}>()

const emit = defineEmits<{
  loaded: []
  retry: []
  copyUrl: [url: string]
  resume: []
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const showBanner = ref(true)

const isBlockedHostOrigin = computed(() => isSameAsHostOrigin(props.url))
const siteId = computed(() => makeExternalSiteId(props.url))
const permissions = computed(() => siteId.value ? browser.getPermissions(siteId.value, 'external') : null)

/**
 * 外部 iframe には `allow-same-origin`、`allow-popups`、`allow-top-navigation`、`allow-downloads` を一切付与しない。
 * HTTP 302 リダイレクトや JS 遷移による TxunOS 本体オリジンへの権限昇格をブラウザ水準で防止する。
 */
const sandboxAttr = computed(() => (permissions.value?.javascript === false ? 'allow-forms' : 'allow-scripts allow-forms'))

const allowAttr = computed(() => {
  const cam = permissions.value?.camera === 'allow' ? 'camera *' : 'camera \'none\''
  const mic = permissions.value?.microphone === 'allow' ? 'microphone *' : 'microphone \'none\''
  return `${cam}; ${mic}; geolocation 'none'`
})
</script>

<template>
  <div class="external-frame-root">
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

    <!-- TxunOS 同一オリジン遮断 -->
    <div
      v-else-if="isBlockedHostOrigin"
      class="state-screen"
    >
      <UIcon
        name="i-lucide-shield-ban"
        class="size-9 text-error"
      />
      <p class="state-title">
        {{ t('apps.browser.hostOriginBlockedTitle') }}
      </p>
      <p class="state-desc">
        {{ t('apps.browser.hostOriginBlockedDesc') }}
      </p>
      <UButton
        size="sm"
        variant="outline"
        icon="i-lucide-copy"
        :label="t('apps.browser.copyUrl')"
        @click="emit('copyUrl', url)"
      />
    </div>

    <!-- 外部サイト隔離表示 + Q15 正直な制約案内 -->
    <template v-else>
      <div
        v-if="showBanner"
        class="external-notice"
      >
        <UIcon
          name="i-lucide-shield"
          class="size-4 shrink-0 text-primary"
        />
        <div class="notice-text">
          <strong>{{ t('apps.browser.externalBannerTitle') }}:</strong>
          {{ t('apps.browser.externalBannerDesc') }}
        </div>
        <div class="notice-actions">
          <UButton
            size="xs"
            variant="soft"
            color="neutral"
            icon="i-lucide-refresh-cw"
            :label="t('apps.browser.externalRetry')"
            @click="emit('retry')"
          />
          <UButton
            size="xs"
            variant="soft"
            color="neutral"
            icon="i-lucide-copy"
            :label="t('apps.browser.copyUrl')"
            @click="emit('copyUrl', url)"
          />
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-x"
            :aria-label="t('core.desktop.window.close')"
            @click="showBanner = false"
          />
        </div>
      </div>

      <iframe
        :key="`${url}:${revision}:${sandboxAttr}:${allowAttr}`"
        :src="url"
        :sandbox="sandboxAttr"
        :allow="allowAttr"
        referrerpolicy="no-referrer"
        :title="title"
        class="external-iframe"
        @load="emit('loaded')"
      />
    </template>
  </div>
</template>

<style lang="scss" scoped>
.external-frame-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--ui-bg);
}

.external-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.625rem;
  font-size: 0.75rem;
  background: var(--ui-bg-elevated);
  border-bottom: 1px solid var(--ui-border);
  color: var(--ui-text-muted);
}

.notice-text {
  flex: 1 1 14rem;
  line-height: 1.4;
}

.notice-actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
}

.external-iframe {
  flex: 1 1 0%;
  width: 100%;
  min-height: 0;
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
