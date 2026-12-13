<script setup lang="ts">
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import { dirnameFsPath, joinFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { fileRefKey } from '#layers/txunos-core/app/composables/useFileBrowser'
import { formatFileSize } from '#layers/txunos-core/app/utils/file-browser'
import { matchesMetadata } from '../../metadata'
import { useLibrary } from '../../library'
import { layout, relink, media, type Media, type Labels } from '../../catalog'

const { windowId } = defineProps<{ windowId: string }>()
const { items, library, direct, active, ready, scan, busy, error, edit, metadata, analyze, fs, report } = useLibrary(windowId)
const { t } = useI18n()
const msg = (key: string) => t('apps.gallery.' + key)
const dialog = useWindowDialog(windowId)
const picker = useFileDialog(windowId)
const intent = useIntent(windowId)
const selected = ref(new Set<string>())
const current = shallowRef<Media>()
watch(current, (item) => {
  if (!item) play.value = false
})
const details = ref(false)
const multi = ref(false)
const sidebar = ref(true)
const filters = ref(false)
const grouped = ref(true)
const size = ref(144)
const query = ref('')
const search = ref('')
const viewport = ref<HTMLElement>()
const width = ref(640)
const height = ref(460)
const top = ref(0)
const album = ref('')
const tag = ref('')
const type = ref('')
const favorite = ref(false)
const sort = ref('indexed')
const reverse = ref(false)
const drive = ref('')
const from = ref('')
const until = ref('')
const dateField = ref('taken')
const format = ref('')
const minimum = ref<number | string>('')
const maximum = ref<number | string>('')
const pixels = ref<number | string>('')
const labels = (item: Media) => library.value.labels[item.key] ?? {}
const tags = computed(() => Array.from(new Set(Object.values(library.value.labels).flatMap(l => l.tags ?? []))).sort())
const folderName = (r: FileRef) => (fs.mounts.value.find(m => m.id === r.mountId)?.name ?? r.mountId) + r.path
const stamp = (item: Media) => item.taken || item.lastModified || 0
const date = (time?: number) => (time ? new Date(time).toLocaleString() : '—')
watch(items, () => {
  if (current.value) {
    const updated = items.value.find(i => i.key === current.value?.key)
    if (updated) current.value = updated
  }
})
const filtered = computed(() => {
  const text = search.value.trim().toLowerCase()
  const ext = format.value.trim().toLowerCase()
  const start = Date.parse(from.value + 'T00:00:00')
  const end = Date.parse(until.value + 'T23:59:59.999')
  const byCapture = dateField.value === 'taken'
  const kind = type.value,
    mount = drive.value
  const min = Number(minimum.value) * 1024,
    max = Number(maximum.value) * 1024,
    resolution = Number(pixels.value) * 1e6
  const starred = favorite.value,
    keyword = tag.value,
    collection = album.value
  const allLabels = library.value.labels
  const by = sort.value
  const needsDate = byCapture && !!(from.value || until.value)
  const pending: Media[] = []
  let failed = 0
  const list = items.value.filter((item) => {
    if ((kind && item.type !== kind) || (mount && item.mountId !== mount)) return false
    if ((item.size ?? 0) < min || (max && (item.size ?? 0) > max)) return false
    if (ext && !item.name.toLowerCase().endsWith('.' + ext)) return false
    if (starred || keyword || collection || text) {
      const l = allLabels[item.key]
      if ((starred && !l?.favorite) || (keyword && !l?.tags?.includes(keyword)) || (collection && !l?.albums?.includes(collection))) return false
      if (text && !item.path.toLowerCase().includes(text)
        && !(l && [...(l.tags ?? []), ...(l.albums ?? [])].some(name => name.toLowerCase().includes(text)))) return false
    }
    const modified = item.lastModified || 0
    if (!byCapture && (modified < start || modified > end)) return false
    if (resolution <= 0 && !needsDate && by !== 'taken') return true
    const state = matchesMetadata(item, resolution, needsDate || by === 'taken', byCapture ? start : NaN, byCapture ? end : NaN)
    if (state === 'pending') {
      pending.push(item)
      return !needsDate && resolution <= 0
    }
    if (state === 'failed') {
      failed++
      return !needsDate && (!resolution || (!!item.width && !!item.height && item.width * item.height >= resolution))
    }
    return state === 'match'
  })
  list.sort((a, b) =>
    by === 'name'
      ? a.name.localeCompare(b.name)
      : by === 'size'
        ? (b.size ?? 0) - (a.size ?? 0)
        : by === 'modified'
          ? (b.lastModified ?? 0) - (a.lastModified ?? 0)
          : stamp(b) - stamp(a)
  )
  return { list: reverse.value ? list.reverse() : list, pending, failed }
})
const result = computed(() => filtered.value.list)
const criteria = [search, sort, reverse, type, album, tag, favorite, direct, from, until, drive, format, minimum, maximum, pixels, dateField]
let analysis: AbortController | undefined
function cancelAnalysis() {
  analysis?.abort()
  analysis = undefined
}
function resumeAnalysis() {
  if (analysis || !active.value || !filtered.value.pending.length || query.value !== search.value) return
  const task = new AbortController()
  analysis = task
  const batch = filtered.value.pending
  void analyze(batch, task.signal).catch((e) => {
    if (!task.signal.aborted) report(e)
  }).finally(() => {
    if (task.signal.aborted) return
    analysis = undefined
    // A scan may have published new candidates during this pass.
    if (batch !== filtered.value.pending) resumeAnalysis()
  })
}
watch([...criteria, query, active, () => library.value.roots], cancelAnalysis, { flush: 'sync' })
watch([filtered, active, query], resumeAnalysis)
const stopAnalysis = onStorageClear((id, area) => {
  if (id === 'gallery' && area === 'cache') cancelAnalysis()
})
onScopeDispose(() => {
  stopAnalysis()
  cancelAnalysis()
})
watch(query, (v, _, clean) => {
  const id = setTimeout(() => {
    search.value = v
  }, 45)
  clean(() => clearTimeout(id))
})
const columns = computed(() => Math.max(1, Math.floor((width.value - 12) / size.value)))
const pitch = computed(() => Math.max(60, Math.floor((width.value - 12) / columns.value)))
const grid = computed(() => layout(result.value, columns.value, pitch.value, grouped.value))
const shown = computed(() => {
  const rows = grid.value.rows
  const start = top.value - pitch.value * 2 - 34
  const end = top.value + height.value + pitch.value
  let lo = 0,
    hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid]!.top < start) lo = mid + 1
    else hi = mid
  }
  let last = lo
  while (last < rows.length && rows[last]!.top < end) last++
  return rows.slice(lo, last)
})
function scroll() {
  top.value = viewport.value?.scrollTop ?? 0
}
function start() {
  if (viewport.value) viewport.value.scrollTop = 0
  top.value = 0
  selected.value.clear()
}
watch(
  criteria,
  start
)
watch([grid, result], ([next, list], [prev, old]) => {
  if (!top.value || !prev) return
  const row = prev.rows.findLast(r => r.top <= top.value)
  if (!row) return
  const anchor = old[row.start]?.key
  const index = list.findIndex(item => item.key === anchor)
  const dest = next.rows.find(r => r.start <= index && index < r.start + r.count)
  if (dest && viewport.value) {
    top.value += dest.top - row.top
    nextTick(() => {
      if (viewport.value) viewport.value.scrollTop = top.value
    })
  }
})
onMounted(() => {
  const el = viewport.value!
  const resize = new ResizeObserver(() => {
    if (!el.clientWidth) return
    width.value = el.clientWidth
    height.value = el.clientHeight
  })
  resize.observe(el)
  if (el.parentElement!.clientWidth < 600) sidebar.value = false
  onBeforeUnmount(() => resize.disconnect())
})
function reset() {
  for (const field of [query, search, type, album, tag, drive, format, from, until, minimum, maximum, pixels]) {
    field.value = ''
  }
  favorite.value = false
  direct.value = undefined
  if (viewport.value && viewport.value.parentElement!.clientWidth < 600) sidebar.value = false
}
async function folder(add: boolean) {
  const ref = await picker.openDirectory()
  if (!ref) return
  reset()
  if (add)
    await edit((lib) => {
      if (!lib.roots.some(r => fileRefKey(r) === fileRefKey(ref))) lib.roots.push(ref)
    })
  else direct.value = ref
}
function removeFolder(ref: FileRef) {
  if (direct.value && fileRefKey(ref) === fileRefKey(direct.value)) reset()
  void edit((lib) => {
    lib.roots = lib.roots.filter(r => fileRefKey(r) !== fileRefKey(ref))
  })
}
async function changeAlbum(action: string) {
  const old = album.value
  const name
    = action === 'deleteAlbum'
      ? ''
      : (await dialog.prompt({ title: msg(action), initialValue: action === 'renameAlbum' ? old : '' }))?.trim()
  if (
    action === 'deleteAlbum'
      ? !(await dialog.confirm({ title: msg(action), description: msg('keep') }))
      : !name || library.value.albums.includes(name)
  )
    return
  await edit((lib) => {
    if (action === 'createAlbum') {
      lib.albums.push(name!)
      return
    }
    const replace = (list: string[]) => list.flatMap(a => (a !== old ? [a] : name ? [name] : []))
    lib.albums = replace(lib.albums)
    for (const l of Object.values(lib.labels)) if (l.albums) l.albums = replace(l.albums)
  })
  album.value = name ?? ''
}
const targets = computed(() =>
  current.value ? [current.value] : selected.value.size ? result.value.filter(i => selected.value.has(i.key)) : []
)
function classify(fn: (l: Labels) => void) {
  const entries = targets.value.slice()
  void edit((lib) => {
    for (const { key, type } of entries) {
      const label = (lib.labels[key] ??= {})
      label.type = type
      fn(label)
    }
  })
}
async function tagItems() {
  const value = (
    await dialog.prompt({
      title: msg('tag'),
      initialValue: targets.value.length === 1 ? labels(targets.value[0]!).tags?.join(', ') : '',
      allowEmpty: true
    })
  )
    ?.split(',')
    .map(t => t.trim())
    .filter(Boolean)
  if (value)
    classify((l) => {
      l.tags = Array.from(new Set([...(targets.value.length > 1 ? (l.tags ?? []) : []), ...value]))
    })
}
function addAlbum(e: Event) {
  const menu = e.target as HTMLSelectElement
  const value = menu.value
  if (value)
    classify((l) => {
      l.albums = Array.from(new Set([...(l.albums ?? []), value]))
    })
  menu.value = ''
}
function toggle(item: Media) {
  if (selected.value.has(item.key)) selected.value.delete(item.key)
  else selected.value.add(item.key)
}
function open(item: Media, event: MouseEvent) {
  if (multi.value || event.ctrlKey || event.metaKey || event.shiftKey) toggle(item)
  else current.value = item
}
async function operate(action: string) {
  const list = targets.value
  const first = list[0]
  if (!first) return
  try {
    if (action === 'relink') {
      const ref = await picker.openFile()
      if (!ref) return
      const replacement = media(await fs.stat(ref))
      if (!replacement) throw new Error(msg('missing'))
      if (!(await edit(lib => relink(lib, first.key, replacement)))) return
      current.value = undefined
      direct.value = { mountId: ref.mountId, path: dirnameFsPath(ref.path) }
      scan()
      return
    }
    if (action === 'rename') {
      const name = await dialog.prompt({ title: msg(action), initialValue: first.name })
      if (name && name !== first.name) await fs.rename(first, name)
      else return
    }
    if (
      action === 'delete'
      && !(await dialog.confirm({
        title: msg(action) + ' (' + list.length + ')',
        description: msg('permanent'),
        destructive: true
      }))
    )
      return
    const dest = ['copy', 'move'].includes(action) ? await picker.openDirectory() : null
    for (const item of list) {
      const ref = { path: item.path, mountId: item.mountId }
      if (action === 'delete') await fs.deleteEntry(ref)
      if (dest && (action === 'copy' || action === 'move')) {
        const target = { mountId: dest.mountId, path: joinFsPath(dest.path, item.name) }
        if (fileRefKey(target) === item.key) continue
        try {
          await fs[action](ref, target)
        } catch (e) {
          if ((e as { code: string }).code !== 'ALREADY_EXISTS') throw e
          if (await dialog.confirm({ title: msg('overwrite'), description: item.name, destructive: true }))
            await fs[action](ref, target, { overwrite: true })
        }
      }
      if (action === 'export') {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(await fs.readFileBlob(item))
        a.download = item.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      }
    }
    if (action === 'rename' || action === 'delete' || (dest && action === 'move')) {
      current.value = undefined
      selected.value.clear()
    }
  } catch (e) {
    report(e)
  }
}
async function send(action: string) {
  const item = targets.value[0]
  if (!item) return
  const ref = { mountId: item.mountId, path: item.path }
  const response = await intent.dispatchIntent(
    action === 'locate'
      ? { action: 'open', items: [{ kind: 'directory', ref: { ...ref, path: dirnameFsPath(ref.path) } }] }
      : { action, items: [{ kind: 'file', ref }] },
    { chooseApp: action === 'open' }
  )
  if (['failed', 'no-candidate'].includes(response.status)) error.value = msg('unavailable')
}

const url = ref('')
const zoom = ref(1)
const x = ref(0)
const y = ref(0)
const play = ref(false)
const gps = ref('')
function fit() {
  zoom.value = 1
  x.value = y.value = 0
}
function step(delta: number) {
  const list = play.value ? result.value.filter(item => item.type === 'image') : result.value
  if (!list.length) return
  const pos = list.findIndex(i => i.key === current.value?.key)
  current.value = list[(pos + delta + list.length) % list.length]
}
function close() {
  current.value = undefined
  play.value = false
  details.value = false
}
watch([() => current.value?.key, active, () => current.value?.unavailable, () => current.value?.missing], async ([, visible], _, clean) => {
  const item = current.value
  fit()
  if (!item || !visible || item.unavailable || item.missing) {
    play.value = false
    return
  }
  let cancelled = false
  clean(() => {
    cancelled = true
    if (url.value) URL.revokeObjectURL(url.value)
    url.value = ''
  })
  try {
    const file = await fs.readFileBlob(item)
    if (!cancelled) url.value = URL.createObjectURL(file)
  } catch (e) {
    report(e)
  }
})
watch([details, current, active], async ([show, item, visible], _, clean) => {
  gps.value = ''
  if (!show || !visible || !item || item.type !== 'image') return
  let stale = false
  clean(() => {
    stale = true
  })
  try {
    const coords = await (await import('exifr')).gps(await fs.readFileBlob(item))
    if (!stale && coords) gps.value = coords.latitude + ', ' + coords.longitude
  } catch {
    /* optional */
  }
})
watch(play, (on, _, clean) => {
  if (on) {
    const id = setInterval(() => step(1), 4000)
    clean(() => clearInterval(id))
  }
})
function navigate(key: string) {
  reset()
  if (key === 'favorites') favorite.value = true
  else if (key !== 'all') type.value = key
}
function pan(e: PointerEvent) {
  if (e.buttons) {
    x.value += e.movementX
    y.value += e.movementY
  }
}
function keys(e: KeyboardEvent) {
  if (!current.value) return
  if (e.key === 'Escape') close()
  if (e.key === 'ArrowLeft') step(-1)
  if (e.key === 'ArrowRight') step(1)
}
useAppIntent(
  windowId,
  async ({ items }, signal) => {
    const item = items[0]
    if (!item || !('ref' in item)) return
    const entry = await fs.stat(item.ref)
    if (signal.aborted) return
    reset()
    direct.value = { mountId: item.ref.mountId, path: entry.kind === 'file' ? dirnameFsPath(entry.path) : entry.path }
    current.value = media(entry)
  },
  () => ready
)
</script>

<template>
  <div
    class="gallery"
    tabindex="0"
    @keydown="keys"
  >
    <header>
      <button
        :title="msg('folders')"
        @click="sidebar = !sidebar"
      >
        <UIcon name="i-lucide-panel-left" />
      </button>
      <input
        v-model="query"
        class="search"
        type="search"
        :placeholder="msg('search')"
      >
      <button
        :class="{ on: filters }"
        @click="filters = !filters"
      >
        <UIcon name="i-lucide-sliders-horizontal" />{{ msg('filters') }}
      </button>
      <button
        :class="{ on: grouped }"
        :title="msg('group')"
        @click="grouped = !grouped"
      >
        <UIcon name="i-lucide-calendar-days" />
      </button>
      <input
        v-model.number="size"
        :aria-label="msg('size')"
        type="range"
        min="84"
        max="256"
        step="12"
      >
      <button
        :class="{ on: multi }"
        @click="multi = !multi; selected.clear()"
      >
        {{ msg('select') }}
      </button>
      <button
        :title="msg('scan')"
        @click="error = ''; scan()"
      >
        <UIcon
          :class="{ 'animate-spin': busy }"
          name="i-lucide-refresh-cw"
        />
      </button>
    </header>
    <section
      v-if="filters"
      class="controls"
    >
      <select v-model="type">
        <option value="">
          {{ msg('all') }}
        </option>
        <option value="image">
          {{ msg('image') }}
        </option>
        <option value="video">
          {{ msg('video') }}
        </option>
      </select>
      <select v-model="drive">
        <option value="">
          {{ msg('drives') }}
        </option>
        <option
          v-for="m in fs.mounts.value"
          :key="m.id"
          :value="m.id"
        >
          {{ m.name }}
        </option>
      </select>
      <select v-model="tag">
        <option value="">
          {{ msg('tags') }}
        </option>
        <option
          v-for="name in tags"
          :key="name"
        >
          {{ name }}
        </option>
      </select>
      <select v-model="album">
        <option value="">
          {{ msg('albums') }}
        </option>
        <option
          v-for="name in library.albums"
          :key="name"
        >
          {{ name }}
        </option>
      </select>
      <label><input
        v-model="favorite"
        type="checkbox"
      > ★</label>
      <input
        v-model="format"
        placeholder="jpg…"
        size="9"
      >
      <select v-model="dateField">
        <option value="taken">
          {{ msg('taken') }}
        </option>
        <option value="modified">
          {{ msg('modified') }}
        </option>
      </select>
      <input
        v-model="from"
        type="date"
      >–<input
        v-model="until"
        type="date"
      >
      <input
        v-model="minimum"
        type="number"
        min="0"
        placeholder="Min KiB"
      ><input
        v-model="maximum"
        type="number"
        min="0"
        placeholder="Max KiB"
      ><input
        v-model="pixels"
        type="number"
        min="0"
        placeholder="Min MP"
      >
      <label>{{ msg('sort') }}
        <select v-model="sort">
          <option
            v-for="key in ['indexed', 'taken', 'modified', 'nameSort', 'size']"
            :key="key"
            :value="key === 'nameSort' ? 'name' : key"
          >
            {{ msg(key) }}
          </option>
        </select></label>
      <button @click="reverse = !reverse">
        ⇅
      </button><button @click="reset">
        {{ msg('reset') }}
      </button>
    </section>
    <div class="workspace">
      <aside v-if="sidebar">
        <button
          v-for="key in ['all', 'image', 'video', 'favorites']"
          :key="key"
          :class="{
            on:
              key === type
              || (key === 'favorites' && favorite)
              || (key === 'all' && !type && !favorite && !direct && !tag && !album)
          }"
          @click="navigate(key)"
        >
          <UIcon
            :name="
              key === 'image'
                ? 'i-lucide-image'
                : key === 'video'
                  ? 'i-lucide-film'
                  : key === 'favorites'
                    ? 'i-lucide-star'
                    : 'i-lucide-images'
            "
          />{{ msg(key) }}
        </button>
        <h3>
          {{ msg('albums') }}<button
            :title="msg('createAlbum')"
            @click="changeAlbum('createAlbum')"
          >
            ＋
          </button>
        </h3>
        <button
          v-for="name in library.albums"
          :key="name"
          :class="{ on: album === name }"
          @click="reset(); album = name"
        >
          {{ name }}
        </button>
        <template v-if="album">
          <button @click="changeAlbum('renameAlbum')">
            {{ msg('renameAlbum') }}
          </button><button @click="changeAlbum('deleteAlbum')">
            {{ msg('deleteAlbum') }}
          </button>
        </template>
        <h3>{{ msg('tags') }}</h3>
        <button
          v-for="name in tags"
          :key="name"
          :class="{ on: tag === name }"
          @click="reset(); tag = name"
        >
          # {{ name }}
        </button>
        <h3>
          {{ msg('folders') }}<button
            :title="msg('register')"
            @click="folder(true)"
          >
            ＋
          </button>
        </h3>
        <div
          v-for="r in library.roots"
          :key="fileRefKey(r)"
          class="folder"
        >
          <button
            :class="{ on: direct && fileRefKey(direct) === fileRefKey(r) }"
            :title="folderName(r)"
            @click="reset(); direct = r"
          >
            {{ folderName(r) }}
          </button>
          <button
            :title="msg('unregister')"
            @click="removeFolder(r)"
          >
            ×
          </button>
        </div>
        <button @click="folder(false)">
          <UIcon name="i-lucide-folder-open" />{{ msg('browse') }}
        </button>
      </aside>
      <main
        ref="viewport"
        @scroll="scroll"
      >
        <div
          v-if="!result.length"
          class="empty"
        >
          <UIcon name="i-lucide-images" />{{ msg(filtered.pending.length ? 'analyzing' : busy ? 'scan' : 'empty')
          }}<button @click="folder(true)">
            {{ msg('register') }}
          </button>
        </div>
        <div :style="{ height: grid.height + 'px', position: 'relative' }">
          <div
            v-for="row in shown"
            :key="row.start"
            class="row"
            :style="{ top: row.top + 'px' }"
          >
            <h2 v-if="row.label">
              {{ row.label }}
            </h2>
            <div
              class="strip"
              :style="{ gridTemplateColumns: 'repeat(' + columns + ',minmax(0,1fr))' }"
            >
              <button
                v-for="item in result.slice(row.start, row.start + row.count)"
                :key="item.key"
                class="tile"
                :class="{ picked: selected.has(item.key) }"
                :title="folderName(item)"
                @click="open(item, $event)"
              >
                <MediaThumbnail
                  :entry="item"
                  :enabled="!!active && !item.missing && !item.unavailable"
                  @metadata="metadata(item, $event)"
                >
                  <UIcon :name="item.type === 'image' ? 'i-lucide-image' : 'i-lucide-film'" />
                </MediaThumbnail>
                <b v-if="labels(item).favorite">★</b><b v-if="item.missing || item.unavailable">{{ msg(item.missing ? 'missing' : 'offline') }}</b>
                <small>{{ item.name }}</small>
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
    <footer>
      {{ direct ? folderName(direct) : msg('all') }} · {{ result.length.toLocaleString() }}
      <span
        v-if="filtered.pending.length"
        role="status"
      >{{ msg('analyzing') }} · {{ filtered.pending.length }}</span>
      <span v-if="filtered.failed">{{ msg('failed') }} · {{ filtered.failed }}</span>
      <span v-if="busy">{{ msg('scan') }}…</span>
    </footer>
    <div
      v-if="current"
      class="viewer"
    >
      <header>
        <button @click="close">
          ✕
        </button><strong>{{ current.name }}</strong>
        <template v-if="current.type === 'image'">
          <button @click="zoom = Math.max(0.2, zoom - 0.25)">
            −
          </button><button @click="fit">
            {{ msg('fit') }}
          </button><button @click="zoom += 0.25">
            ＋
          </button><button
            :class="{ on: play }"
            @click="play = !play"
          >
            {{ msg('slides') }}
          </button>
        </template>
        <button @click="details = !details">
          {{ msg('details') }}
        </button>
      </header>
      <div class="stage">
        <img
          v-if="url && current.type === 'image'"
          :src="url"
          :alt="current.name"
          draggable="false"
          :style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')' }"
          @pointerdown="($event.target as HTMLElement).setPointerCapture($event.pointerId)"
          @pointermove="pan"
          @wheel.prevent="zoom = Math.min(10, Math.max(0.2, zoom - $event.deltaY * 0.002))"
        >
        <video
          v-if="url && current.type === 'video'"
          :key="url"
          :src="url"
          controls
          playsinline
          preload="metadata"
        />
        <button
          class="prev"
          @click="step(-1)"
        >
          ‹
        </button><button
          class="next"
          @click="step(1)"
        >
          ›
        </button>
        <section v-if="details">
          {{ folderName(current) }}<br>{{ current.mime }} · {{ formatFileSize(current.size ?? 0) }}<br>{{ msg('taken') }}
          {{ date(current.taken) }}<br>{{ msg('modified') }} {{ date(current.lastModified) }}<br>
          {{ current.width ?? '—' }} × {{ current.height ?? '—' }} · {{ current.duration ?? '—' }} s<br>EXIF
          {{ current.orientation ?? '—' }} {{ gps }}<br>
          {{ labels(current).tags?.join(', ') }} {{ labels(current).albums?.join(', ') }}
        </section>
      </div>
    </div>
    <section
      v-if="targets.length"
      class="actions controls"
    >
      <button
        @click="close(); selected.clear()"
      >
        ✕ {{ targets.length }}
      </button>
      <button
        :class="{ on: targets.every((i) => labels(i).favorite) }"
        @click="classify((l) => (l.favorite = !l.favorite))"
      >
        ★
      </button>
      <button @click="tagItems">
        {{ msg('tag') }}
      </button>
      <select @change="addAlbum">
        <option value="">
          {{ msg('add') }}
        </option>
        <option
          v-for="name in library.albums"
          :key="name"
        >
          {{ name }}
        </option>
      </select>
      <button
        v-if="album"
        @click="classify((l) => (l.albums = l.albums?.filter((a) => a !== album)))"
      >
        {{ msg('remove') }}
      </button>
      <template v-if="targets.length === 1">
        <button
          v-if="targets[0]?.missing"
          @click="operate('relink')"
        >
          {{ msg('relink') }}
        </button>
        <button @click="operate('rename')">
          {{ msg('rename') }}
        </button>
        <button
          v-for="key in ['open', 'locate', ...(targets[0]?.type === 'image' ? ['wallpaper'] : [])]"
          :key="key"
          @click="send(key)"
        >
          {{ msg(key) }}
        </button>
      </template>
      <button
        v-for="key in ['copy', 'move', 'export', 'delete']"
        :key="key"
        :class="{ danger: key === 'delete' }"
        @click="operate(key)"
      >
        {{ msg(key) }}
      </button>
    </section>
    <button
      v-if="error"
      class="error"
      @click="error = ''"
    >
      {{ error }} ×
    </button>
  </div>
</template>

<style scoped>
.gallery {
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  background: var(--ui-bg);
  color: var(--ui-text);
  font-size: 13px;
  container-type: inline-size;
}
header,
.controls,
.folder,
footer,
h3 {
  display: flex;
  align-items: center;
  gap: 5px;
}
header,
.controls {
  padding: 8px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--ui-border);
}
button,
select,
input {
  padding: 5px 8px;
  border-radius: 7px;
  cursor: pointer;
  background: var(--ui-bg);
  color: var(--ui-text);
  min-width: 0;
}
button {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  text-align: left;
  white-space: nowrap;
}
button:hover,
button.on {
  background: var(--ui-bg-accented);
  color: var(--ui-primary);
}
input,
select {
  border: 1px solid var(--ui-border);
}
input[type='range'],
input[type='number'] {
  width: 86px;
}
.search,
header strong {
  flex: 1;
  min-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.workspace {
  flex: 1;
  display: flex;
  min-height: 0;
}
aside {
  width: 184px;
  padding: 10px;
  overflow: auto;
  background: var(--ui-bg-muted);
  border-right: 1px solid var(--ui-border);
}
aside > button,
.folder > button:first-child {
  width: 100%;
  background: transparent;
  padding: 8px;
}
aside button.on,
aside button:hover {
  background: var(--ui-bg);
  color: var(--ui-primary);
}
h3 {
  font-size: 11px;
  color: var(--ui-text-muted);
  justify-content: space-between;
  margin: 18px 4px 4px;
  font-weight: 600;
}
main {
  flex: 1;
  min-width: 0;
  overflow: auto;
  overflow-anchor: none;
}
.empty {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 16px;
  height: 100%;
  color: var(--ui-text-muted);
}
.row {
  position: absolute;
  left: 8px;
  right: 8px;
}
h2 {
  height: 34px;
  line-height: 34px;
  font-weight: 600;
}
.strip {
  display: grid;
  gap: 5px;
}
.tile {
  padding: 0;
  aspect-ratio: 1;
  position: relative;
  background: var(--ui-bg-muted);
  border-radius: 8px;
}
.tile.picked {
  outline: 3px solid var(--ui-primary);
  outline-offset: -3px;
}
.tile .media-thumbnail {
  width: 100%;
  height: 100%;
  font-size: 28px;
  color: var(--ui-text-muted);
}
.tile b,
.tile small {
  position: absolute;
  left: 0;
  padding: 3px 6px;
  background: #0009;
  color: white;
  border-radius: 4px;
  font-size: 11px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tile b {
  top: 0;
  color: gold;
}
.tile small {
  bottom: 0;
  opacity: 0;
}
.tile:hover small,
.tile:focus small {
  opacity: 1;
}
footer {
  padding: 4px 12px;
  color: var(--ui-text-muted);
  font-size: 11px;
}
.viewer {
  position: absolute;
  inset: 0 0 0;
  display: flex;
  flex-direction: column;
  background: #101014;
  z-index: 3;
  padding-bottom: 52px;
}
.viewer header,
.actions {
  background: var(--ui-bg);
}
.stage {
  flex: 1;
  display: grid;
  place-items: center;
  overflow: hidden;
  min-height: 0;
  position: relative;
}
.stage img,
.stage video {
  width: 100%;
  height: 100%;
  object-fit: contain;
  min-height: 0;
  touch-action: none;
}
.stage button {
  position: absolute;
  top: 45%;
  font-size: 32px;
  background: #18181b99;
  color: white;
}
.prev {
  left: 8px;
}
.next {
  right: 8px;
}
.stage section {
  position: absolute;
  top: 0;
  right: 0;
  padding: 16px;
  max-width: 70%;
  background: #101014cf;
  color: white;
  overflow-wrap: anywhere;
}
.actions {
  z-index: 4;
  max-height: 30%;
  overflow: auto;
}
.controls {
  max-height: 32%;
  overflow: auto;
}
.error {
  position: absolute;
  top: 48px;
  left: 10%;
  max-width: 80%;
  z-index: 5;
  background: var(--ui-bg);
  box-shadow: 0 2px 14px #0003;
  white-space: normal;
}
.danger,
.error {
  color: var(--ui-error);
}
@container (max-width:600px) {
  aside {
    position: absolute;
    z-index: 2;
    max-height: 75%;
    box-shadow: 0 5px 16px #0002;
  }
}
</style>
