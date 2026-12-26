<script setup lang="ts">
defineProps<{
  sourceName?: string | null;
}>();
</script>

<template>
  <span v-if="sourceName" class="download-source-badge" :title="sourceName">
    <span class="download-source-label">{{ sourceName }}</span>
  </span>
</template>

<style scoped>
.download-source-badge {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  max-width: 100%;
  min-height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--smw-button-primary);
  font: var(--smw-font-control);
}

.download-source-badge > .download-source-label {
  min-width: 0;
  overflow: hidden;
  color: #fff;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
