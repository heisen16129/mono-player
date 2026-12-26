<script setup lang="ts">
defineProps<{
  artist: string;
  title: string;
}>();
</script>

<template>
  <span class="queue-info">
    <strong>{{ title }}</strong>
    <small>{{ artist }}</small>
  </span>
</template>

<style scoped>
.queue-info {
  display: grid;
  min-width: 0;
  gap: 3px;
}

.queue-info strong,
.queue-info small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-info strong {
  color: var(--smw-text-primary);
  font: var(--smw-font-nav);
  font-size: var(--smw-text-meta-size);
}

.queue-info small {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
