<script setup lang="ts">
const props = defineProps<{ windowId: string }>()

const fileSystem = useFileSystem()
const manager = useDriveManagement(props.windowId)
const message = useFileSystemMessages()
const { t } = useI18n()

const groups = ['internal', 'external'] as const
const usageColors = ['primary', 'info', 'success', 'warning', 'secondary'] as const
const sizes = ref<Record<string, number>>({})
const estimate = ref<StorageEstimate>()
const scanError = ref('')
const scanning = ref(false)
const requesting = ref(false)
let controller: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined

const driveItems = computed(() => fileSystem.mounts.value
  .filter(drive => drive.kind === 'internal' && sizes.value[drive.id] !== undefined)
  .map((drive, index) => ({
    label: drive.name,
    value: sizes.value[drive.id] ?? 0,
    color: usageColors[index % usageColors.length]
  })))
const internalTotal = computed(() => driveItems.value.reduce((total, item) => total + item.value, 0))
const usageItems = computed(() => [{ label: t('apps.settings.originUsed'), value: estimate.value?.usage ?? 0 }])

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const unit = Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]}`
}

async function refreshUsage(): Promise<void> {
  controller?.abort()
  const current = new AbortController()
  controller = current
  scanning.value = true
  scanError.value = ''
  try {
    const drives = fileSystem.mounts.value.filter(mount => mount.kind === 'internal' && mount.available)
    const results = drives.map(async (drive) => {
      try {
        const size = await fileSystem.measureDrive(drive.id, current.signal)
        return [drive.id, size] as const
      } catch (error) {
        if (!current.signal.aborted) scanError.value = message(error)
        return undefined
      }
    })
    const [entries, origin] = await Promise.all([Promise.all(results), fileSystem.estimateStorage()])
    if (current.signal.aborted) return
    sizes.value = Object.fromEntries(entries.filter(item => item !== undefined))
    estimate.value = origin
  } catch (error) {
    if (!current.signal.aborted) scanError.value = message(error)
  } finally {
    if (!current.signal.aborted) scanning.value = false
  }
}

async function requestPersistence(): Promise<void> {
  requesting.value = true
  try {
    await fileSystem.requestPersistence()
  } finally {
    requesting.value = false
  }
}

const unsubscribe = fileSystem.subscribe(() => {
  if (!Object.keys(sizes.value).length) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    void refreshUsage()
  }, 200)
})
onScopeDispose(() => {
  unsubscribe()
  clearTimeout(timer)
  controller?.abort()
})
onMounted(async () => {
  await fileSystem.restoreMounts()
  await fileSystem.refreshPersistence()
  estimate.value = await fileSystem.estimateStorage()
})
</script>

<template>
  <div class="section-content min-w-0 space-y-5">
    <section
      v-for="kind in groups"
      :key="kind"
      class="min-w-0 space-y-2"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="wrap-anywhere font-semibold">
          {{ t(`core.desktop.filesystem.${kind}`) }}
        </h3>
        <UButton
          v-if="kind === 'internal'"
          icon="i-lucide-plus"
          size="sm"
          variant="soft"
          :disabled="!fileSystem.isOpfsSupported.value"
          :label="t('core.desktop.filesystem.create')"
          @click="manager.create"
        />
        <UButton
          v-else
          icon="i-lucide-folder-plus"
          size="sm"
          variant="soft"
          :disabled="!fileSystem.isExternalSupported.value"
          :loading="fileSystem.isRequesting.value"
          :label="t('core.desktop.filesystem.addExternal')"
          @click="manager.addExternal"
        />
      </div>
      <p
        v-if="fileSystem.isRestored.value && (kind === 'internal' ? !fileSystem.isOpfsSupported.value : !fileSystem.isExternalSupported.value)"
        class="text-sm text-muted"
      >
        {{ t(kind === 'internal' ? 'core.desktop.filesystem.opfsUnsupported' : 'core.desktop.filesystem.externalUnsupported') }}
      </p>
      <UAlert
        v-if="kind === 'internal' ? fileSystem.internalError.value : fileSystem.externalError.value"
        color="error"
        :description="t(`core.desktop.filesystem.errors.${kind === 'internal' ? fileSystem.internalError.value : fileSystem.externalError.value}`)"
      />
      <div
        v-for="drive in fileSystem.mounts.value.filter(mount => mount.kind === kind)"
        :key="drive.id"
        class="flex items-center gap-2 rounded-lg border border-default px-3 py-2"
      >
        <UIcon
          :name="kind === 'internal' ? 'i-lucide-hard-drive' : 'i-lucide-folder'"
          class="shrink-0 text-muted"
        />
        <div class="min-w-0 flex-1">
          <div class="truncate">
            {{ drive.name }}
          </div>
          <div
            v-if="!drive.available"
            class="text-xs text-muted"
          >
            {{ t('core.desktop.filesystem.errors.UNAVAILABLE') }}
          </div>
        </div>
        <UBadge
          v-if="drive.id === fileSystem.defaultMountId"
          variant="subtle"
        >
          {{ t('apps.settings.defaultDrive') }}
        </UBadge>
        <UDropdownMenu :items="manager.items(drive)">
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-ellipsis"
            :aria-label="t('core.desktop.filesystem.options')"
          />
        </UDropdownMenu>
      </div>
    </section>

    <section class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="wrap-anywhere font-semibold">
          {{ t('apps.settings.storageUsage') }}
        </h3>
        <UButton
          variant="ghost"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :loading="scanning"
          :aria-label="t('apps.fileManager.refresh')"
          @click="refreshUsage"
        />
      </div>
      <p
        v-if="scanError"
        class="text-sm text-error"
      >
        {{ scanError }}
      </p>
      <div class="space-y-1">
        <p class="text-sm">
          {{ t('apps.settings.internalFileSizes') }}
        </p>
        <UProgressGroup
          v-if="driveItems.length"
          :items="driveItems"
          :max="Math.max(internalTotal, 1)"
        >
          <template #item-trailing="{ item }">
            {{ formatSize(item.value) }}
          </template>
        </UProgressGroup>
      </div>
      <div class="space-y-1">
        <p class="text-sm">
          {{ t('apps.settings.originEstimate') }}
        </p>
        <template v-if="estimate?.quota">
          <UProgressGroup
            :items="usageItems"
            :max="estimate.quota"
          />
          <p class="text-sm text-muted">
            {{ formatSize(estimate.usage ?? 0) }} / {{ formatSize(estimate.quota) }}
          </p>
        </template>
        <p
          v-else-if="!scanning"
          class="text-sm text-muted"
        >
          {{ t('apps.settings.estimateUnavailable') }}
        </p>
      </div>
    </section>

    <section class="space-y-2">
      <h3 class="wrap-anywhere font-semibold">
        {{ t('apps.settings.storagePersistence') }}
      </h3>
      <p class="text-sm">
        {{ t(`apps.settings.persistence.${fileSystem.persistence.value}`) }}
      </p>
      <p class="text-sm text-muted">
        {{ t('apps.settings.persistenceHint') }}
      </p>
      <UButton
        size="sm"
        variant="soft"
        :disabled="fileSystem.persistence.value === 'unsupported'"
        :loading="requesting"
        :label="t('apps.settings.requestPersistence')"
        @click="requestPersistence"
      />
    </section>
  </div>
</template>

<style scoped>
.section-content {
  padding: 1.25rem;
}
</style>
