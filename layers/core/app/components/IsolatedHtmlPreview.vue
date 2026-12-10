<script setup lang="ts">
import { createLocalHtmlPreview } from '../utils/local-html'

const props = defineProps<{ html: string, title: string, allowScripts?: boolean, revision?: number }>()
const srcdoc = computed(() => createLocalHtmlPreview(props.html, props.allowScripts))
</script>

<template>
  <iframe
    :key="revision"
    :title="title"
    :srcdoc="srcdoc"
    :sandbox="allowScripts ? 'allow-scripts' : ''"
    referrerpolicy="no-referrer"
  />
</template>
