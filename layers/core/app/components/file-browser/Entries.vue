<script setup lang="ts">
import type { ContextMenuItem } from '@nuxt/ui'
import type { FileSystemEntry } from '../../utils/filesystem-types'
import type { FileBrowserLayout } from '../../composables/useFileBrowser'
import { fileRefKey as keyFor } from '../../composables/useFileBrowser'
import { formatFileSize, getFileIcon, getFileTypeName } from '../../utils/file-browser'

const props = defineProps<{
  entries: readonly FileSystemEntry[]
  selected: ReadonlySet<string>
  layout: FileBrowserLayout
  available: boolean
  loading: boolean
  entryMenu?: (entry: FileSystemEntry) => ContextMenuItem[] | ContextMenuItem[][]
  favorite?: (entry: FileSystemEntry) => boolean
  selectable?: (entry: FileSystemEntry) => boolean
}>()

const emit = defineEmits<{
  select: [entry: FileSystemEntry, event: MouseEvent | KeyboardEvent]
  activate: [entry: FileSystemEntry]
}>()
const ContextMenu = resolveComponent('UContextMenu')
const { t } = useI18n()
const previews = useFilePreviews()
const viewport = ref<HTMLElement>()
const width = ref(480)
const height = ref(480)
const top = ref(0)
const columns = computed(() => (props.layout === 'list' ? 1 : Math.max(1, Math.floor((width.value + 12) / 100))))
const pitch = computed(() => (props.layout === 'list' ? 38 : 96))
const first = computed(() => Math.max(0, Math.floor(top.value / pitch.value) - 2))
const total = computed(() => Math.ceil(props.entries.length / columns.value))
const end = computed(() => Math.min(total.value, first.value + Math.ceil(height.value / pitch.value) + 5))
const shown = computed(() => props.entries.slice(first.value * columns.value, end.value * columns.value))
const before = computed(() => first.value * pitch.value)
const after = computed(() => (total.value - end.value) * pitch.value)
function scroll() {
  top.value = viewport.value?.scrollTop ?? 0
}
function keydown(e: KeyboardEvent) {
  if (!viewport.value || !(e.target instanceof HTMLElement)) return
  const delta: Record<string, number> = { ArrowDown: columns.value, ArrowUp: -columns.value, ArrowLeft: -1, ArrowRight: 1 }
  const step = delta[e.key]
  if (!step) return
  const nodes = () => Array.from(viewport.value!.querySelectorAll<HTMLElement>('.grid-item,tr[tabindex]'))
  const i = nodes().indexOf(e.target)
  if (i < 0) return
  e.preventDefault()
  const next = Math.max(0, Math.min(props.entries.length - 1, first.value * columns.value + i + step))
  const y = Math.floor(next / columns.value) * pitch.value
  if (y < top.value || y + pitch.value > top.value + height.value) {
    viewport.value.scrollTop = Math.max(0, y - height.value / 2)
    scroll()
  }
  nextTick(() => nodes()[next - first.value * columns.value]?.focus())
}
onMounted(() => {
  const target = viewport.value!
  const observer = new ResizeObserver(() => {
    width.value = target.clientWidth || 480
    height.value = target.clientHeight || 480
    scroll()
  })
  observer.observe(target)
  onBeforeUnmount(() => observer.disconnect())
})
watch(
  () => [props.layout, props.entries],
  () => {
    if (viewport.value && (before.value >= total.value * pitch.value || !top.value)) {
      viewport.value.scrollTop = 0
      scroll()
    }
  }
)
</script>

<template>
  <div
    ref="viewport"
    class="browser-entries"
    @scroll="scroll"
    @keydown="keydown"
  >
    <!-- Loading state -->
    <div
      v-if="loading"
      class="loading-overlay"
    >
      <UIcon
        name="i-lucide-refresh-cw"
        class="spin-icon"
      />
      <span>{{ t('core.desktop.fileBrowser.loading') }}</span>
    </div>

    <!-- Empty Directory -->
    <div
      v-else-if="available && entries.length === 0"
      class="empty-state"
    >
      <UIcon
        name="i-lucide-folder-open"
        class="empty-icon"
      />
      <p>{{ t('core.desktop.fileBrowser.empty') }}</p>
    </div>

    <!-- Grid layout -->
    <div
      v-else-if="available && layout === 'grid'"
      class="grid-view"
      :style="{
        paddingTop: before + 'px',
        paddingBottom: after + 'px',
        gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`
      }"
    >
      <component
        :is="entryMenu ? ContextMenu : 'div'"
        v-for="entry in shown"
        :key="keyFor(entry)"
        v-bind="entryMenu ? { items: entryMenu(entry) } : {}"
      >
        <button
          type="button"
          class="grid-item"
          :aria-pressed="selected.has(keyFor(entry))"
          :aria-disabled="selectable && !selectable(entry) ? true : undefined"
          :class="{ selected: selected.has(keyFor(entry)) }"
          @click="emit('select', entry, $event)"
          @dblclick="emit('activate', entry)"
          @keydown.enter.prevent="emit('activate', entry)"
        >
          <div class="icon-container">
            <MediaThumbnail
              :entry="entry"
              :enabled="previews"
            >
              <UIcon
                :name="getFileIcon(entry)"
                :class="['file-icon', entry.kind === 'directory' ? 'icon-dir' : 'icon-file']"
              />
            </MediaThumbnail>
            <UIcon
              v-if="favorite?.(entry)"
              name="i-lucide-star"
              class="fav-badge"
            />
          </div>
          <span
            class="file-name"
            :title="entry.name"
          >{{ entry.name }}</span>
        </button>
      </component>
    </div>

    <!-- List layout -->
    <div
      v-else-if="available && layout === 'list'"
      class="list-view"
    >
      <table class="file-table">
        <thead>
          <tr>
            <th>{{ t('core.desktop.fileBrowser.headerName') }}</th>
            <th>{{ t('core.desktop.fileBrowser.headerSize') }}</th>
            <th>{{ t('core.desktop.fileBrowser.headerType') }}</th>
            <th>{{ t('core.desktop.fileBrowser.headerModified') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-if="before"
            :style="{ height: before + 'px' }"
          />
          <tr
            v-for="entry in shown"
            :key="keyFor(entry)"
            :class="{ selected: selected.has(keyFor(entry)) }"
            tabindex="0"
            :aria-selected="selected.has(keyFor(entry))"
            :aria-disabled="selectable && !selectable(entry) ? true : undefined"
            @keydown.space.prevent="emit('select', entry, $event)"
            @click="emit('select', entry, $event)"
            @dblclick="emit('activate', entry)"
            @keydown.enter.prevent="emit('activate', entry)"
          >
            <td class="col-name">
              <component
                :is="entryMenu ? ContextMenu : 'div'"
                v-bind="entryMenu ? { items: entryMenu(entry) } : {}"
              >
                <div class="name-cell">
                  <MediaThumbnail
                    :entry="entry"
                    :enabled="previews"
                  >
                    <UIcon
                      :name="getFileIcon(entry)"
                      :class="['file-icon-mini', entry.kind === 'directory' ? 'icon-dir' : 'icon-file']"
                    />
                  </MediaThumbnail>
                  <span
                    class="item-name"
                    :title="entry.name"
                  >{{ entry.name }}</span>
                  <UIcon
                    v-if="favorite?.(entry)"
                    name="i-lucide-star"
                    class="fav-mini-badge"
                  />
                </div>
              </component>
            </td>
            <td>{{ entry.kind === 'directory' ? '-' : formatFileSize(entry.size ?? 0) }}</td>
            <td>
              {{ entry.kind === 'directory' ? t('core.desktop.fileBrowser.propKindDir') : getFileTypeName(entry.path) }}
            </td>
            <td>{{ entry.lastModified ? new Date(entry.lastModified).toLocaleString() : '-' }}</td>
          </tr>
          <tr
            v-if="after"
            :style="{ height: after + 'px' }"
          />
        </tbody>
      </table>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.browser-entries {
  height: 100%;
  overflow: auto;
  overflow-anchor: none;
  position: relative;
  min-height: 5rem;
  min-width: 0;
}
.grid-item {
  width: 100%;
  height: 84px;
}
.grid-view {
  grid-auto-rows: 84px;
}
.grid-view .media-thumbnail {
  width: 44px;
  height: 44px;
  border-radius: 6px;
}
.list-view .media-thumbnail {
  width: 20px;
  height: 20px;
  border-radius: 3px;
}
.list-view small {
  display: none;
}
tr[tabindex] {
  height: 38px;
}
td {
  white-space: nowrap;
}

.grid-item:focus-visible,
tr:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}
.loading-overlay {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.2);
  z-index: 10;
  gap: 0.5rem;
  color: var(--ui-text-muted);
  font-size: 0.8125rem;

  .spin-icon {
    font-size: 1.5rem;
    animation: spin 1s linear infinite;
  }
}

@keyframes spin {
  100% {
    transform: rotate(360deg);
  }
}

// Empty State
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 70%;
  color: var(--ui-text-muted);
  font-size: 0.875rem;
  gap: 0.5rem;

  .empty-icon {
    font-size: 3rem;
    opacity: 0.3;
    color: var(--ui-primary);
  }
}

// Grid View (Standard Icon Mode)
.grid-view {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
  gap: 12px;

  .grid-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
    padding: 0.5rem 0.25rem;
    border-radius: 0.375rem;
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    text-align: center;
    transition: all 0.1s ease;
    width: 100%;

    &:hover {
      background: rgba(255, 255, 255, 0.05);
      border-color: var(--ui-border);
    }

    &.selected {
      background: color-mix(in srgb, var(--ui-primary) 10%, transparent);
      border-color: var(--ui-primary);
      box-shadow: 0 0 0 1px var(--ui-primary);
    }

    .icon-container {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;

      .file-icon {
        font-size: 2.25rem;
      }

      .icon-dir {
        color: var(--ui-primary);
      }

      .icon-file {
        color: var(--ui-text-muted);
      }

      .fav-badge {
        position: absolute;
        bottom: -2px;
        right: -2px;
        font-size: 0.65rem;
        color: var(--ui-warning);
        background: var(--ui-bg);
        border-radius: 50%;
        padding: 1px;
      }
    }

    .file-name {
      font-size: 0.725rem;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: inherit;
    }
  }
}

// List View (Explorer Detail View)
.list-view {
  border: 1px solid var(--ui-border);
  border-radius: 0.375rem;
  background: var(--ui-bg);
  overflow: visible;
  flex: 1;
  min-height: 0;

  .file-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
    text-align: left;

    th,
    td {
      padding: 0.5rem 0.75rem;
      border-bottom: 1px solid var(--ui-border);
    }

    th {
      background: var(--ui-bg-elevated);
      font-weight: 600;
      color: var(--ui-text-muted);
      user-select: none;
      position: sticky;
      top: 0;
      z-index: 10;
    }

    tr {
      cursor: pointer;
      transition: background-color 0.1s ease;

      &:hover {
        background: rgba(255, 255, 255, 0.03);
      }

      &.selected {
        background: color-mix(in srgb, var(--ui-primary) 10%, transparent);
        td {
          border-bottom-color: var(--ui-primary);
        }
      }
    }

    .col-name {
      max-width: 18rem;
    }

    .name-cell {
      display: flex;
      align-items: center;
      gap: 0.5rem;

      .file-icon-mini {
        font-size: 1.125rem;
      }

      .icon-dir {
        color: var(--ui-primary);
      }

      .icon-file {
        color: var(--ui-text-muted);
      }

      .item-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .fav-mini-badge {
        font-size: 0.7rem;
        color: var(--ui-warning);
        margin-left: 0.25rem;
      }
    }
  }
}
</style>
