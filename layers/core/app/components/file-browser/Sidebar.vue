<script setup lang="ts">
import type { ContextMenuItem } from '@nuxt/ui'
import type { FileRef, FileSystemEntry, FileSystemMount } from '../../utils/filesystem-types'
import { basenameFsPath } from '../../utils/filesystem-path'
import { fileRefKey as keyFor } from '../../composables/useFileBrowser'
import { sameFileRef } from '../../composables/useFileFavorites'

defineProps<{
  current?: FileRef
  expanded: ReadonlyMap<string, FileRef>
  treeErrors: ReadonlyMap<string, unknown>
  treeRows: (mountId: string) => { entry: FileSystemEntry, depth: number }[]
  driveMenu?: (mount: FileSystemMount) => ContextMenuItem[]
}>()

const emit = defineEmits<{ navigate: [ref: FileRef], toggle: [ref: FileRef] }>()
const ContextMenu = resolveComponent('UContextMenu')
const fileSystem = useFileSystem()
const { favorites, load } = useFileFavorites()
const message = useFileSystemMessages()
const { t } = useI18n()
const driveKinds = ['internal', 'external'] as const

function mountLabel(id: string): string {
  return fileSystem.mounts.value.find(mount => mount.id === id)?.name ?? id
}

onMounted(load)
</script>

<template>
  <aside class="sidebar">
    <div class="sidebar-section">
      <p class="section-title">
        {{ t('core.desktop.fileBrowser.favorites') }}
      </p>
      <div class="section-items">
        <button
          v-for="favorite in favorites"
          :key="keyFor(favorite)"
          type="button"
          class="sidebar-item"
          :class="{ active: current && sameFileRef(current, favorite) }"
          :title="`${mountLabel(favorite.mountId)}:${favorite.path}`"
          @click="emit('navigate', favorite)"
        >
          <UIcon
            name="i-lucide-folder-heart"
            class="item-icon"
          />
          <span>{{ basenameFsPath(favorite.path) || mountLabel(favorite.mountId) }}</span>
        </button>
        <slot name="legacy-favorites" />
      </div>
    </div>

    <div
      v-for="kind in driveKinds"
      :key="kind"
      class="sidebar-section"
    >
      <div class="flex items-center justify-between">
        <p class="section-title">
          {{ t(`core.desktop.filesystem.${kind}`) }}
        </p>
        <slot
          name="drive-heading"
          :kind="kind"
        />
      </div>
      <p
        v-if="fileSystem.isRestored.value && (kind === 'external' ? !fileSystem.isExternalSupported.value : !fileSystem.isOpfsSupported.value)"
        class="px-2 text-xs text-muted"
      >
        {{ t(kind === 'external' ? 'core.desktop.filesystem.externalUnsupported' : 'core.desktop.filesystem.opfsUnsupported') }}
      </p>
      <div
        v-for="mount in fileSystem.mounts.value.filter(item => item.kind === kind)"
        :key="mount.id"
        class="section-items"
      >
        <component
          :is="driveMenu ? ContextMenu : 'div'"
          v-bind="driveMenu ? { items: driveMenu(mount) } : {}"
        >
          <div class="flex min-w-0 items-center gap-0.5">
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              :disabled="!mount.available"
              :icon="expanded.has(keyFor({ mountId: mount.id, path: '/' })) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
              :aria-label="t('core.desktop.fileBrowser.toggleTree', { name: mount.name })"
              :aria-expanded="expanded.has(keyFor({ mountId: mount.id, path: '/' }))"
              @click="emit('toggle', { mountId: mount.id, path: '/' })"
            />
            <button
              type="button"
              class="sidebar-item min-w-0 flex-1"
              :class="{ active: current?.mountId === mount.id && current.path === '/' }"
              :title="mount.name"
              @click="emit('navigate', { mountId: mount.id, path: '/' })"
            >
              <UIcon
                name="i-lucide-hard-drive"
                class="item-icon shrink-0"
              />
              <span>{{ mount.name }}</span>
            </button>
            <slot
              name="drive-actions"
              :mount="mount"
            />
          </div>
        </component>
        <p
          v-if="expanded.has(keyFor({ mountId: mount.id, path: '/' })) && treeErrors.get(keyFor({ mountId: mount.id, path: '/' }))"
          class="ps-4 text-xs text-error"
        >
          {{ message(treeErrors.get(keyFor({ mountId: mount.id, path: '/' }))) }}
        </p>
        <template
          v-for="{ entry, depth } in treeRows(mount.id)"
          :key="keyFor(entry)"
        >
          <div
            class="flex min-w-0 items-center gap-0.5"
            :style="{ paddingInlineStart: `${Math.min(depth, 8) * 0.75}rem` }"
          >
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              :icon="expanded.has(keyFor(entry)) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
              :aria-label="t('core.desktop.fileBrowser.toggleTree', { name: entry.name })"
              :aria-expanded="expanded.has(keyFor(entry))"
              @click="emit('toggle', entry)"
            />
            <button
              type="button"
              class="sidebar-item min-w-0"
              :class="{ active: current && sameFileRef(current, entry) }"
              :title="entry.name"
              @click="emit('navigate', entry)"
            >
              <UIcon
                name="i-lucide-folder"
                class="item-icon shrink-0"
              />
              <span>{{ entry.name }}</span>
            </button>
          </div>
          <p
            v-if="expanded.has(keyFor(entry)) && treeErrors.get(keyFor(entry))"
            class="ps-5 text-xs text-error"
          >
            {{ message(treeErrors.get(keyFor(entry))) }}
          </p>
        </template>
      </div>
    </div>
  </aside>
</template>

<style lang="scss" scoped>
.sidebar {
  width: 100%;
  height: 100%;
  background: var(--ui-bg-elevated);
  padding: 0.75rem 0.5rem;
  overflow-y: auto;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;

  .sidebar-section {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;

    .section-title {
      font-size: 0.65rem;
      font-weight: 700;
      color: var(--ui-text-muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin: 0 0.5rem 0.25rem;
      display: flex;
      align-items: center;
      gap: 0.375rem;

      .section-icon {
        font-size: 0.75rem;
      }
    }

    .section-items {
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
    }

    .sidebar-item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.375rem 0.5rem;
      border-radius: 0.375rem;
      background: transparent;
      border: none;
      color: var(--ui-text);
      cursor: pointer;
      text-align: left;
      font-size: 0.75rem;
      transition: background-color 0.1s ease;
      width: 100%;

      &:hover {
        background: rgba(255, 255, 255, 0.05);
      }

      &.active {
        background: color-mix(in srgb, var(--ui-primary) 12%, transparent);
        color: var(--ui-primary);
        font-weight: 600;

        .item-icon {
          color: var(--ui-primary);
        }
      }

      .item-icon {
        color: var(--ui-text-muted);
        font-size: 0.875rem;
      }

      span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .sidebar-empty {
      font-size: 0.7rem;
      color: var(--ui-text-muted);
      padding: 0.5rem;
      text-align: center;
    }
  }

}
</style>
