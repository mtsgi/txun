<script setup lang="ts">
import { formatFileSize } from '#layers/txunos-core/app/utils/file-browser'
import type { DownloadRecord } from '../../types/browser'
import { useBrowserStore } from '../../stores/browser'

const props = defineProps<{
  windowId: string
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const fileDialog = useFileDialog(props.windowId)
const intent = useIntent(props.windowId)

async function pickDownloadDir(): Promise<void> {
  const dir = await fileDialog.openDirectory({
    title: t('apps.browser.changeDownloadDir'),
    initialDirectory: browser.settings.defaultDownloadDir
  })
  if (dir) {
    await browser.updateSettings({ defaultDownloadDir: dir })
  }
}

async function openDownloadedFile(dl: DownloadRecord): Promise<void> {
  await intent.dispatchIntent({
    action: 'open',
    items: [{ kind: 'file', ref: dl.targetRef }]
  })
}

async function openContainingFolder(dl: DownloadRecord): Promise<void> {
  await intent.dispatchIntent({
    action: 'open',
    items: [{ kind: 'directory', ref: { mountId: dl.targetRef.mountId, path: browser.dirnameFsPath(dl.targetRef.path) } }]
  })
}
</script>

<template>
  <div class="downloads-panel">
    <div class="panel-header">
      <div class="flex items-center gap-2">
        <UIcon
          name="i-lucide-download"
          class="size-4 text-primary"
        />
        <span class="font-semibold">{{ t('apps.browser.downloads') }}</span>
      </div>
      <div class="flex items-center gap-1">
        <UButton
          v-if="browser.downloads.some(d => d.status !== 'in-progress')"
          size="xs"
          variant="ghost"
          color="neutral"
          :label="t('apps.browser.downloadClearCompleted')"
          @click="browser.clearCompletedDownloads()"
        />
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-x"
          @click="emit('close')"
        />
      </div>
    </div>

    <div class="panel-body">
      <div class="dir-row">
        <div class="min-w-0">
          <div class="text-xs text-muted">
            {{ t('apps.browser.downloadDir') }}
          </div>
          <code class="text-xs truncate block">{{ browser.settings.defaultDownloadDir.mountId }}:{{ browser.settings.defaultDownloadDir.path }}</code>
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

      <p class="hint-text">
        {{ t('apps.browser.downloadExternalNotice') }}
      </p>

      <div
        v-if="browser.downloads.length > 0"
        class="dl-list"
      >
        <div
          v-for="dl in browser.downloads"
          :key="dl.id"
          class="dl-item"
        >
          <div class="dl-top">
            <span class="font-medium truncate">{{ dl.filename }}</span>
            <UBadge
              size="xs"
              :color="dl.status === 'completed' ? 'success' : dl.status === 'in-progress' ? 'primary' : dl.status === 'cancelled' ? 'neutral' : 'error'"
              variant="subtle"
            >
              {{ dl.status }}
            </UBadge>
          </div>
          <div class="text-xs text-muted">
            {{ formatFileSize(dl.receivedBytes) }}
            <template v-if="dl.totalBytes">
              / {{ formatFileSize(dl.totalBytes) }}
            </template>
            <span
              v-if="dl.error"
              class="text-error ml-1"
            >{{ dl.error }}</span>
          </div>
          <div class="flex gap-1.5 mt-1">
            <UButton
              v-if="dl.status === 'in-progress'"
              size="xs"
              color="error"
              variant="soft"
              :label="t('apps.browser.downloadCancel')"
              @click="browser.cancelDownload(dl.id)"
            />
            <template v-else-if="dl.status === 'completed'">
              <UButton
                size="xs"
                variant="soft"
                icon="i-lucide-external-link"
                :label="t('apps.browser.downloadOpen')"
                @click="openDownloadedFile(dl)"
              />
              <UButton
                size="xs"
                variant="ghost"
                color="neutral"
                icon="i-lucide-folder"
                @click="openContainingFolder(dl)"
              />
            </template>
          </div>
        </div>
      </div>
      <p
        v-else
        class="hint-text"
      >
        {{ t('apps.browser.noDownloads') }}
      </p>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.downloads-panel {
  position: absolute;
  top: 0.25rem;
  right: 0.5rem;
  z-index: 35;
  width: min(22rem, calc(100% - 1rem));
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
  padding: 0.625rem 0.75rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg);
}

.panel-body {
  padding: 0.75rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.dir-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem;
  border-radius: 0.5rem;
  background: var(--ui-bg);
  border: 1px solid var(--ui-border);
}

.dl-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.dl-item {
  padding: 0.5rem;
  border-radius: 0.5rem;
  background: var(--ui-bg);
  border: 1px solid var(--ui-border);
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.dl-top {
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
</style>
