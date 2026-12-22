<script setup lang="ts">
import KeyLauncherPreviewButton from './components/KeyLauncherPreviewButton.vue';
import ShortcutEnableSwitch from './components/ShortcutEnableSwitch.vue';
</script>

<template>
  <div class="shortcut-controls">
    <ShortcutEnableSwitch />
    <KeyLauncherPreviewButton />
  </div>
</template>

<style scoped>
.shortcut-controls {
  display: grid;
  gap: 8px;
}

</style>

