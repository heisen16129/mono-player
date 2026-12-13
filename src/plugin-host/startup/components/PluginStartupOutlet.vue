<script setup lang="ts">
import StartupPackageFrame from './StartupPackageFrame.vue';

defineProps<{ shellReady: boolean; playPackage: boolean }>();
const emit = defineEmits<{ presentationFinished: [] }>();
</script>

<template>
  <div class="startup-host-overlay">
    <div class="startup-host-placeholder" role="status">
      <span aria-hidden="true">M</span>
    </div>
    <StartupPackageFrame v-if="playPackage" :shell-ready="shellReady" @finished="emit('presentationFinished')" />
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
.startup-host-placeholder {
  display: grid;
  place-items: center;
  min-height: 100vh;
}
.startup-host-overlay:has(:deep(.startup-package.visible)) .startup-host-placeholder {
  visibility: hidden;
}
.startup-host-placeholder > span {
  display: grid;
  width: 48px;
  height: 48px;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  background: var(--smw-button-primary);
  font-size: 24px;
  font-weight: 800;
}
</style>
