<!-- #region responsive-app -->
<script setup lang="ts">
const props = defineProps<{ windowId: string }>()
const { t } = useI18n()
const { notify } = useDesktopNotification()

const query = ref('')
const items = ref(['guide/getting-started', 'api/intent', 'cookbook/minimal-app'])
const filtered = computed(() =>
  items.value.filter(item => item.toLowerCase().includes(query.value.trim().toLowerCase()))
)

function handlePing(): void {
  notify(t('apps.helloNotes.ping', { id: props.windowId }), { type: 'info', icon: 'i-lucide-sparkles' })
}
</script>

<template>
  <div class="sample-app">
    <div class="sample-toolbar">
      <UInput
        v-model="query"
        icon="i-lucide-search"
        size="sm"
        :placeholder="t('apps.helloNotes.search')"
      />
      <UButton
        icon="i-lucide-bell"
        size="sm"
        :aria-label="t('apps.helloNotes.notify')"
        @click="handlePing"
      >
        <span class="toolbar-label">{{ t('apps.helloNotes.notify') }}</span>
      </UButton>
    </div>
    <ul class="sample-list">
      <li
        v-for="item in filtered"
        :key="item"
      >
        {{ item }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.sample-app {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0.75rem;
  gap: 0.75rem;
}

.sample-toolbar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

@container (max-width: 480px) {
  .sample-toolbar {
    flex-wrap: wrap;
  }

  .toolbar-label {
    display: none;
  }
}

.sample-list {
  flex: 1;
  overflow: auto;
  list-style: none;
  padding: 0;
  margin: 0;
}
</style>
<!-- #endregion responsive-app -->
