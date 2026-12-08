<script setup lang="ts">
import { useWindowDialogStore } from '../../stores/window-dialog'
import type { WindowPromptError } from '../../stores/window-dialog'

const dialogs = useWindowDialogStore()
const { t } = useI18n()
const active = computed(() => dialogs.active)
const requests = computed(() => active.value ? [active.value] : [])
const value = ref('')
const error = ref<WindowPromptError>()
const errorMessage = computed(() => error.value === 'required' ? t('core.desktop.dialog.required') : error.value?.message)

watch(active, (request) => {
  value.value = request?.kind === 'prompt' ? request.options.initialValue ?? '' : ''
  error.value = undefined
}, { immediate: true, flush: 'sync' })

function updateValue(id: number, input: string): void {
  if (active.value?.id !== id) return
  value.value = input
  error.value = undefined
}

function submit(id: number): void {
  const failure = dialogs.submit(id, value.value)
  if (failure) error.value = failure
}

function onOpenChange(id: number, open: boolean): void {
  if (!open) dialogs.cancel(id)
}
</script>

<template>
  <UModal
    v-for="request in requests"
    :key="request.id"
    :open="true"
    :title="request.options.title || t(`core.desktop.dialog.${request.kind}`)"
    :description="request.options.description"
    :close="false"
    scrollable
    :ui="{
      overlay: 'z-[10010]',
      content: 'max-w-md',
      wrapper: 'min-w-0',
      title: 'wrap-anywhere',
      description: 'whitespace-pre-wrap wrap-anywhere'
    }"
    @update:open="onOpenChange(request.id, $event)"
  >
    <template #body>
      <form
        class="space-y-4"
        @submit.prevent="submit(request.id)"
      >
        <UFormField
          v-if="request.kind === 'prompt'"
          :label="request.options.inputLabel || t('core.desktop.dialog.input')"
          :error="errorMessage"
        >
          <UInput
            :model-value="value"
            :placeholder="request.options.placeholder"
            class="w-full"
            autofocus
            @update:model-value="updateValue(request.id, $event)"
          />
        </UFormField>

        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            v-if="request.kind !== 'alert'"
            type="button"
            color="neutral"
            variant="soft"
            class="max-w-full whitespace-normal wrap-anywhere"
            :label="request.options.cancelLabel || t('core.desktop.dialog.cancel')"
            @click="dialogs.cancel(request.id)"
          />
          <UButton
            type="submit"
            :color="request.kind === 'confirm' && request.options.destructive ? 'error' : 'primary'"
            class="max-w-full whitespace-normal wrap-anywhere"
            :label="request.options.confirmLabel || t('core.desktop.dialog.ok')"
          />
        </div>
      </form>
    </template>
  </UModal>
</template>
