<script setup lang="ts">
defineProps<{
  countLabel: string;
  title: string;
}>();
</script>

<template>
  <h2 class="add-playlist-title">
    {{ title }}
    <span>{{ countLabel }}</span>
  </h2>
</template>

<style scoped>
.add-playlist-title {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin: 0;
  color: var(--smw-text-primary);
  font: var(--smw-font-panel-title);
}

.add-playlist-title span {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
