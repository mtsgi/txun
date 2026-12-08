<script setup lang="ts">
import { useIntentStore } from '../../stores/intent'

const store = useIntentStore()
const { t, te } = useI18n()
const selected = ref('')
const requests = computed(() => store.activeChoice ? [store.activeChoice] : [])
const match = computed(() => store.activeChoice?.candidates.find(candidate => candidate.app.id === selected.value))

watch(() => store.activeChoice?.id, () => {
  selected.value = ''
}, { flush: 'sync' })

function submit(id: number, always: boolean): void {
  if (match.value) store.finishChoice(id, { appId: match.value.app.id, always })
}
</script>

<template>
  <UModal
    v-for="request in requests"
    :key="request.id"
    :open="true"
    :title="t('core.desktop.intent.chooseTitle')"
    :description="request.label"
    :close="false"
    scrollable
    :ui="{ overlay: 'z-[10010]', content: 'max-w-lg', description: 'whitespace-pre-line wrap-anywhere max-h-28 overflow-auto' }"
    @update:open="open => { if (!open) store.finishChoice(request.id) }"
  >
    <template #body>
      <form
        class="space-y-4"
        @submit.prevent="submit(request.id, request.mode === 'settings')"
      >
        <template
          v-for="supported in [true, false]"
          :key="String(supported)"
        >
          <URadioGroup
            v-if="request.candidates.some(c => Boolean(c.specificity) === supported)"
            v-model="selected"
            :legend="t(supported ? 'core.desktop.intent.matches' : 'core.desktop.intent.others')"
            variant="card"
            :items="request.candidates.filter(c => Boolean(c.specificity) === supported).map(({ app }) => ({
              value: app.id,
              label: te(app.nameKey) ? t(app.nameKey) : app.name,
              icon: app.icon
            }))"
          >
            <template #label="{ item }">
              <span class="flex items-center gap-2">
                <UIcon
                  :name="item.icon"
                  class="size-5 shrink-0"
                />
                {{ item.label }}
              </span>
            </template>
          </URadioGroup>
        </template>
        <UAlert
          v-if="match && !match.specificity"
          color="warning"
          variant="soft"
          icon="i-lucide-triangle-alert"
          :description="t('core.desktop.intent.unsupported')"
        />
        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            type="button"
            color="neutral"
            variant="soft"
            :label="t('core.desktop.dialog.cancel')"
            @click="store.finishChoice(request.id)"
          />
          <UButton
            v-if="request.mode !== 'settings'"
            type="submit"
            variant="soft"
            :disabled="!match"
            :label="t('core.desktop.intent.once')"
          />
          <UButton
            type="button"
            :disabled="!match"
            :label="t('core.desktop.intent.always')"
            @click="submit(request.id, true)"
          />
        </div>
      </form>
    </template>
  </UModal>
</template>
