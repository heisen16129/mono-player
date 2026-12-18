<script setup lang="ts">
import StartupPackageFrame from './StartupPackageFrame.vue';

defineProps<{ shellReady: boolean; playPackage: boolean }>();
const emit = defineEmits<{ presentationFinished: [cleanup: Promise<void>] }>();
</script>

<template>
  <div class="startup-host-overlay">
    <StartupPackageFrame v-if="playPackage" :shell-ready="shellReady" @finished="emit('presentationFinished', $event)" />
  </div>
</template>

<style scoped>
.startup-host-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: var(--smw-bg-canvas);
}
/* The already-mounted Shell is behind this overlay while a page retracts. */
.startup-host-overlay:has(:deep(.startup-package.revealing)) {
  background: transparent;
}
</style>
