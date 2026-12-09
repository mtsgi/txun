<script setup lang="ts">
const colorMode = useColorMode()
</script>

<template>
  <UApp :class="colorMode.value === 'dark' ? 'dark' : ''">
    <NuxtPage />
  </UApp>
</template>
