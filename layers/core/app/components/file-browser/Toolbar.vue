<script setup lang="ts">
import type { FileRef } from '../../utils/filesystem-types'
import { splitFsPath } from '../../utils/filesystem-path'
import type { FileBrowserLayout, FileBrowserSort } from '../../composables/useFileBrowser'

const props = defineProps<{ current?: FileRef, canBack: boolean, canForward: boolean, loading: boolean }>()
const emit = defineEmits<{ navigate: [ref: FileRef], back: [], forward: [], up: [], refresh: [] }>()
const layout = defineModel<FileBrowserLayout>('layout', { required: true })
const sort = defineModel<FileBrowserSort>('sort', { required: true })
const search = defineModel<string>('search', { required: true })
const recursive = defineModel<boolean>('recursive', { required: true })
const { t } = useI18n()
const fs = useFileSystem()

const breadcrumbs = computed(() => {
  const target = props.current
  if (!target) return []
  const parts = splitFsPath(target.path)
  const mount = fs.mounts.value.find(item => item.id === target.mountId)
  return [mount?.name ?? target.mountId, ...parts].map((label, i) => ({
    label,
    onClick: () => emit('navigate', { mountId: target.mountId, path: '/' + parts.slice(0, i).join('/') })
  }))
})

const navigation = computed(() => [
  { key: 'back', disabled: !props.canBack, icon: 'i-lucide-arrow-left', action: () => emit('back') },
  { key: 'forward', disabled: !props.canForward, icon: 'i-lucide-arrow-right', action: () => emit('forward') },
  { key: 'up', disabled: !props.current || props.current.path === '/', icon: 'i-lucide-arrow-up', action: () => emit('up') },
  { key: 'refresh', disabled: !props.current, icon: 'i-lucide-refresh-cw', action: () => emit('refresh') }
])

const sortItems: { value: FileBrowserSort, key: string }[] = [
  { value: 'name', key: 'nameAsc' },
  { value: 'name-desc', key: 'nameDesc' },
  { value: 'size', key: 'sizeDesc' },
  { value: 'modified', key: 'modifiedDesc' }
]
const previews = useFilePreviews()
const options = computed(() => [
  [{
    label: t('core.desktop.fileBrowser.thumbnails'),
    type: 'checkbox' as const,
    checked: previews.value,
    onUpdateChecked: (value: boolean) => { previews.value = value }
  }, {
    label: t('core.desktop.fileBrowser.recursiveSearch'),
    type: 'checkbox' as const,
    checked: recursive.value,
    onUpdateChecked: (checked: boolean) => { recursive.value = checked }
  }],
  sortItems.map(({ value, key }) => ({
    label: t(`core.desktop.fileBrowser.${key}`),
    icon: sort.value === value ? 'i-lucide-check' : undefined,
    onSelect: () => { sort.value = value }
  }))
])
const layouts = ['grid', 'list'] as const
</script>

<template>
  <div class="browser-toolbar">
    <div class="flex items-center gap-0.5">
      <slot name="leading" />
      <UButton
        v-for="{ key, disabled, icon, action } in navigation"
        :key="key"
        type="button"
        size="xs"
        variant="ghost"
        color="neutral"
        :icon="icon"
        :disabled="disabled"
        :loading="key === 'refresh' && loading"
        :aria-label="t(`core.desktop.fileBrowser.${key}`)"
        @click="action"
      />
    </div>
    <div class="browser-breadcrumb">
      <UBreadcrumb :items="breadcrumbs" />
    </div>
    <div
      v-if="current"
      class="browser-tools"
    >
      <UInput
        v-model="search"
        icon="i-lucide-search"
        :aria-label="t('core.desktop.fileBrowser.searchPlaceholder')"
        :placeholder="t('core.desktop.fileBrowser.searchPlaceholder')"
        class="browser-search"
        @keydown.enter.prevent
      />
      <UDropdownMenu
        :items="options"
        :portal="false"
      >
        <UButton
          type="button"
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-sliders-horizontal"
          :aria-label="t('core.desktop.fileBrowser.options')"
        />
      </UDropdownMenu>
      <slot name="actions" />
      <UButton
        v-for="item in layouts"
        :key="item"
        type="button"
        size="xs"
        :variant="layout === item ? 'soft' : 'ghost'"
        color="neutral"
        :icon="item === 'grid' ? 'i-lucide-grid' : 'i-lucide-list'"
        :aria-label="t(`core.desktop.fileBrowser.${item}`)"
        :aria-pressed="layout === item"
        @click="layout = item"
      />
    </div>
  </div>
</template>

<style scoped>
.browser-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
  padding: 0.4rem;
  border-bottom: 1px solid var(--ui-border);
}
.browser-breadcrumb {
  flex: 1;
  min-width: 6rem;
  max-width: 100%;
  overflow-x: auto;
  white-space: nowrap;
  background: var(--ui-bg-elevated);
  border: 1px solid var(--ui-border);
  border-radius: 0.375rem;
  padding: 0.15rem 0.35rem;
}
.browser-tools { display: flex; flex-wrap: wrap; gap: 0.25rem; align-items: center; }
.browser-search { width: min(9rem, 40cqw); }
</style>
