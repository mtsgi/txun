<script setup lang="ts">
const props = defineProps<{ windowId: string }>()
const dialogs = useWindowDialogStore()
const desktop = useDesktopStore()
const { t } = useI18n()
const host = ref<HTMLElement>()
const stack = computed(() => dialogs.stackFor(props.windowId))
const active = computed(() => stack.value.at(-1))
const front = computed(() => !dialogs.active && desktop.topWindow?.id === props.windowId)
const priorFocus = new Map<number, HTMLElement>()
let caller: HTMLElement | undefined

function surface(id: number): HTMLElement | null | undefined {
  return host.value?.querySelector<HTMLElement>(`[data-dialog-id="${id}"]`)
}

function focusables(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('a[href], button, input, textarea, select, [tabindex], [contenteditable="true"]')]
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"]') && el.getClientRects().length > 0)
}

function focusDialog(id: number): void {
  const element = surface(id)
  if (!element) return
  const previous = priorFocus.get(id)
  const initial = element.querySelector<HTMLElement>('input[data-dialog-initial], [data-dialog-initial] input, button[data-dialog-initial]')
  const target = previous?.isConnected && element.contains(previous) ? previous : initial ?? focusables(element)[0] ?? element
  target.focus()
}

watch([() => active.value?.id, front], async ([id, isFront], [previous]) => {
  const focused = document.activeElement
  if (previous !== undefined && focused instanceof HTMLElement && surface(previous)?.contains(focused)) {
    priorFocus.set(previous, focused)
  }
  if (id !== undefined && previous === undefined && focused instanceof HTMLElement
    && host.value?.parentElement?.contains(focused)) {
    caller = focused
  }
  for (const key of priorFocus.keys()) {
    if (!stack.value.some(request => request.id === key)) priorFocus.delete(key)
  }
  await nextTick()
  if (!isFront || !front.value || active.value?.id !== id) return
  if (id !== undefined) {
    if (!surface(id)?.contains(document.activeElement)) focusDialog(id)
  } else if (previous !== undefined && caller?.isConnected && host.value?.parentElement?.contains(caller)) {
    caller.focus({ preventScroll: true })
    caller = undefined
  }
})

function onKeydown(event: KeyboardEvent, id: number): void {
  if (!front.value || active.value?.id !== id || event.isComposing || event.defaultPrevented) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    dialogs.cancel(id)
    return
  }
  if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey) event.stopPropagation()
  if (event.key !== 'Tab') return
  const element = surface(id)
  if (!element) return
  const items = focusables(element)
  if (!items.length) {
    event.preventDefault()
    element.focus()
    return
  }
  const edge = event.shiftKey ? items[0] : items.at(-1)
  if (document.activeElement === edge || !items.includes(document.activeElement as HTMLElement)) {
    event.preventDefault()
    const target = event.shiftKey ? items.at(-1) : items[0]
    target?.focus()
  }
}
</script>

<template>
  <div
    ref="host"
    class="window-dialog-host"
    :class="{ 'has-dialog': active }"
  >
    <div
      v-for="request in stack"
      :key="request.id"
      class="window-dialog-layer"
      :inert="request.id !== active?.id"
    >
      <section
        class="window-dialog-surface"
        :class="{ 'file-surface': request.kind === 'file' }"
        :data-dialog-id="request.id"
        :role="request.id === active?.id ? 'dialog' : undefined"
        :aria-labelledby="`window-dialog-title-${request.id}`"
        :aria-describedby="request.kind !== 'file' && request.options.description ? `window-dialog-description-${request.id}` : undefined"
        tabindex="-1"
        @keydown="onKeydown($event, request.id)"
      >
        <DesktopFileDialog
          v-if="request.kind === 'file'"
          :request-id="request.id"
          :window-id="windowId"
          :file="request.file"
        />
        <template v-else>
          <h2
            :id="`window-dialog-title-${request.id}`"
            class="text-base font-semibold wrap-anywhere"
          >
            {{ request.options.title || t(`core.desktop.dialog.${request.kind}`) }}
          </h2>
          <p
            v-if="request.options.description"
            :id="`window-dialog-description-${request.id}`"
            class="mt-2 mb-4 whitespace-pre-wrap text-sm text-muted wrap-anywhere"
          >
            {{ request.options.description }}
          </p>
          <DesktopWindowDialogForm
            class="mt-3"
            :request="request"
          />
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.window-dialog-host {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  container: window-dialog / size;
}
.window-dialog-host.has-dialog { pointer-events: auto; }
.window-dialog-layer {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  padding: 12px;
  background: rgb(0 0 0 / 32%);
}
.window-dialog-surface {
  width: min(100%, 28rem);
  max-height: 100%;
  overflow: auto;
  padding: 1rem;
  background: var(--ui-bg);
  color: var(--ui-text);
  border: 1px solid var(--ui-border);
  border-radius: var(--desktop-radius);
  box-shadow: 0 12px 40px rgb(0 0 0 / 30%);
  outline: none;
}
.file-surface {
  width: min(100%, 58rem);
  height: min(100%, 37rem);
  padding: 0;
  overflow: hidden;
}
@container window-dialog (max-width: 520px) {
  .window-dialog-layer:has(.file-surface) { padding: 0; }
  .file-surface { border: 0; border-radius: 0; }
}
@container window-dialog (max-height: 300px) {
  .window-dialog-layer { padding: 0.25rem; }
  .window-dialog-layer:has(.file-surface) { padding: 0; }
  .window-dialog-surface { overscroll-behavior: contain; padding: 0.5rem; }
  .file-surface { padding: 0; border-radius: 0; overflow: auto; }
}
</style>
