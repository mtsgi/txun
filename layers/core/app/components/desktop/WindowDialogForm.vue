<script setup lang="ts">
import type { WindowDialogRequest, WindowPromptError } from '../../stores/window-dialog'

const props = defineProps<{ request: WindowDialogRequest, autofocus?: boolean }>()
const dialogs = useWindowDialogStore()
const { t } = useI18n()
const value = ref(props.request.kind === 'prompt' ? props.request.options.initialValue ?? '' : '')
const error = ref<WindowPromptError>()
const errorMessage = computed(() => error.value === 'required' ? t('core.desktop.dialog.required') : error.value?.message)

function submit(): void {
  error.value = dialogs.submit(props.request.id, value.value)
}
</script>

<template>
  <form
    class="space-y-4"
    @submit.prevent="submit"
  >
    <UFormField
      v-if="request.kind === 'prompt'"
      :label="request.options.inputLabel || t('core.desktop.dialog.input')"
      :error="errorMessage"
    >
      <UInput
        v-model="value"
        :placeholder="request.options.placeholder"
        class="w-full"
        data-dialog-initial
        :autofocus="autofocus"
        @update:model-value="error = undefined"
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
      <template v-if="request.kind === 'choice'">
        <UButton
          v-for="choice in request.options.choices"
          :key="choice.id"
          type="button"
          :color="choice.destructive ? 'error' : 'primary'"
          :label="choice.label"
          @click="dialogs.submit(request.id, choice.id)"
        />
      </template>
      <UButton
        v-else
        type="submit"
        :color="request.kind === 'confirm' && request.options.destructive ? 'error' : 'primary'"
        class="max-w-full whitespace-normal wrap-anywhere"
        :label="request.options.confirmLabel || t('core.desktop.dialog.ok')"
      />
    </div>
  </form>
</template>
