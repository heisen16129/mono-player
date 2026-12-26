<script setup lang="ts">
import { version } from '../../../../../../package.json';
</script>

<template>
  <small class="version-info">v{{ version }}</small>
</template>

<style scoped>
.version-info {
  display: flex;
  align-items: center;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
