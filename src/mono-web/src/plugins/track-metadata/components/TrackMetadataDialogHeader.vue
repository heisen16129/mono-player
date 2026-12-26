<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
defineProps<{
  trackTitle: string;
}>();
</script>

<template>
  <div class="metadata-dialog-title">
    <h2>{{ uiText('更改元数据') }}</h2>
    <p>{{ trackTitle }}</p>
  </div>
</template>

<style scoped>
.metadata-dialog-title h2 {
  margin: 0;
  color: var(--smw-text-primary);
  font: var(--smw-font-panel-title);
}

.metadata-dialog-title p {
  max-width: 520px;
  margin: 5px 0 0;
  overflow: hidden;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
