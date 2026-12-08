<script setup lang="ts">
// docs:start window
const { windowId } = defineProps<{ windowId: string }>()
const { t } = useI18n()
const note = ref('')
// docs:end

const fs = useFileSystem()
// docs:start filesystem
async function saveNote(value: string): Promise<string> {
  await fs.restoreMounts()
  const target = { mountId: fs.defaultMountId, path: '/example-note.txt' }
  await fs.writeTextFile(target, value, { overwrite: true })
  return fs.readTextFile(target)
}
// docs:end

// docs:start intent
const { dispatchIntent } = useIntent(windowId)
async function openFilesystemDocs() {
  return await dispatchIntent({
    action: 'open',
    items: [{ kind: 'url', url: 'txun://docs/api/filesystem#operations' }]
  })
}

useAppIntent(windowId, ({ items }, signal) => {
  for (const item of items) {
    if (!signal.aborted && item.kind === 'text') note.value = item.text
  }
})
// docs:end

const dialog = useWindowDialog(windowId)
const files = useFileDialog()
// docs:start dialogs
async function loadNote(): Promise<void> {
  const target = await files.open({ mode: 'open-file', filters: ['.txt'] })
  if (!target || Array.isArray(target)) return
  note.value = await fs.readTextFile(target)
}

async function clearNote(): Promise<void> {
  const value = note.value
  const confirmed = await dialog.confirm({
    title: t('apps.exampleNotes.clear'),
    destructive: true
  })
  if (confirmed && note.value === value) note.value = ''
}
// docs:end

// docs:start state
const { loadState, saveState } = useDesktopStorage()
const storageKey = 'app:example-notes:settings'
const settings = ref({ wrap: true })

onMounted(async () => {
  settings.value = await loadState<typeof settings.value>(storageKey) ?? settings.value
})

async function setWrap(wrap: boolean): Promise<void> {
  const next = { ...settings.value, wrap }
  await saveState(storageKey, next)
  settings.value = next
}
// docs:end
</script>

<template>
  <section class="example-notes">
    <UTextarea
      v-model="note"
      :aria-label="t('apps.exampleNotes.name')"
      :wrap="settings.wrap ? 'soft' : 'off'"
    />
    <div class="example-notes-actions">
      <UButton @click="loadNote">
        {{ t('apps.exampleNotes.open') }}
      </UButton>
      <UButton @click="saveNote(note)">
        {{ t('apps.exampleNotes.save') }}
      </UButton>
      <UButton @click="clearNote">
        {{ t('apps.exampleNotes.clear') }}
      </UButton>
      <UButton @click="setWrap(!settings.wrap)">
        {{ t('apps.exampleNotes.wrap') }}
      </UButton>
      <UButton @click="openFilesystemDocs">
        {{ t('apps.exampleNotes.help') }}
      </UButton>
    </div>
  </section>
</template>

<style scoped>
.example-notes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10rem;
  gap: 1rem;
}
.example-notes-actions {
  display: grid;
  gap: 0.5rem;
  align-content: start;
}
@container (max-width: 520px) {
  .example-notes {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
