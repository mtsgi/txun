<script setup lang="ts">
import type { FileSystemEntry } from '../utils/filesystem-types'

const props = defineProps<{ entry: FileSystemEntry, enabled?: boolean }>()
const emit = defineEmits<{ metadata: [info: { width: number, height: number, duration?: number }] }>()
const service = useThumbnail()
const target = ref<HTMLElement>()
const priority = ref(-1)
const url = ref('')
const duration = ref('')
const visible = ref(!document.hidden)
function failed() {
  URL.revokeObjectURL(url.value)
  url.value = ''
}
function visibility() {
  visible.value = !document.hidden
}
onMounted(() => {
  if (!globalThis.IntersectionObserver) return
  const observer = new IntersectionObserver(
    ([item]) => {
      if (!item) return
      const box = item.boundingClientRect
      const root = item.rootBounds
      priority.value = !item.isIntersecting ? -1 : root && box.bottom > root.top + 120 && box.top < root.bottom - 120 ? 2 : 1
    },
    { rootMargin: '120px' }
  )
  observer.observe(target.value!)
  document.addEventListener('visibilitychange', visibility)
  onBeforeUnmount(() => {
    observer.disconnect()
    document.removeEventListener('visibilitychange', visibility)
  })
})
watch(
  [() => thumbnailKey(props.entry), () => priority.value >= 0 && visible.value && props.enabled !== false, service.revision],
  ([, needed], _, clean) => {
    if (!needed) return
    const controller = new AbortController()
    const revision = service.revision.value
    const timer = setTimeout(async () => {
      const result = await service.request(props.entry, controller.signal, priority.value)
      if (controller.signal.aborted || !result || revision !== service.revision.value) return
      const { blob, ...info } = result
      url.value = URL.createObjectURL(blob)
      if (info.duration)
        duration.value = Math.floor(info.duration / 60) + ':' + String(Math.floor(info.duration % 60)).padStart(2, '0')
      emit('metadata', info)
    }, 45)
    clean(() => {
      clearTimeout(timer)
      controller.abort()
      if (url.value) URL.revokeObjectURL(url.value)
      url.value = duration.value = ''
    })
  }
)
</script>

<template>
  <span
    ref="target"
    class="media-thumbnail"
  >
    <img
      v-if="url"
      :src="url"
      alt=""
      @error="failed"
    >
    <slot v-else />
    <small v-if="duration">{{ duration }}</small>
  </span>
</template>

<style scoped>
.media-thumbnail {
  position: relative;
  display: inline-grid;
  place-items: center;
  overflow: hidden;
  flex: none;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  position: absolute;
  inset: 0;
}
small {
  position: absolute;
  right: 3px;
  bottom: 3px;
  background: #000b;
  color: white;
  border-radius: 4px;
  padding: 0 4px;
  font-size: 11px;
}
</style>
