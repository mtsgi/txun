<!-- #region guarded-preview -->
<script setup lang="ts">
const { windowId } = defineProps<{ windowId: string }>()
const html = ref('')
const dialog = useWindowDialog(windowId)

useWindowCloseGuard(windowId, async () => {
  const snapshot = html.value
  if (!snapshot) return true
  const action = await dialog.choose({
    title: 'Discard the preview?',
    choices: [{ id: 'discard', label: 'Discard', destructive: true }]
  })
  return action === 'discard' && { validate: () => html.value === snapshot }
})
</script>

<template>
  <UTextarea v-model="html" />
  <IsolatedHtmlPreview
    :html="html"
    title="HTML preview"
  />
</template>
<!-- #endregion guarded-preview -->
