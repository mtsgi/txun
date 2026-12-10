<script setup lang="ts">
import type { Component } from 'vue'

const props = defineProps<{ windowId: string }>()
const { t } = useI18n()
const loadError = ref(false)
const workspace = shallowRef<Component>()

async function load() {
  loadError.value = false
  try {
    workspace.value = (await import('../editor/EditorWorkspace.vue')).default
  } catch {
    loadError.value = true
  }
}

onMounted(load)
</script>

<template>
  <component
    :is="workspace"
    v-if="workspace"
    :window-id="props.windowId"
  />
  <div
    v-else-if="loadError"
    class="p-4"
  >
    <UAlert
      color="warning"
      :description="t('apps.textEditor.engineUnavailable')"
    />
    <UButton
      class="mt-3"
      :label="t('apps.textEditor.retry')"
      @click="load"
    />
  </div>
  <div
    v-else
    class="p-4 text-muted"
    role="status"
  >
    {{ t('apps.textEditor.loading') }}
  </div>
</template>
