<script setup lang="ts">
const dialogs = useWindowDialogStore()
const { t } = useI18n()
const requests = computed(() => dialogs.active ? [dialogs.active] : [])
</script>

<template>
  <UModal
    v-for="active in requests"
    :key="active.id"
    :open="true"
    :title="active.options.title || t(`core.desktop.dialog.${active.kind}`)"
    :description="active.options.description"
    :close="false"
    scrollable
    :ui="{
      overlay: 'z-[10010]',
      content: 'max-w-md',
      wrapper: 'min-w-0',
      title: 'wrap-anywhere',
      description: 'whitespace-pre-wrap wrap-anywhere'
    }"
    @update:open="open => { if (!open) dialogs.cancel(active.id) }"
  >
    <template #body>
      <DesktopWindowDialogForm
        :request="active"
        :data-txun-desktop-dialog="active.id"
        autofocus
      />
    </template>
  </UModal>
</template>
