<script setup lang="ts">
import { formatDuration } from '../../../utils/format';

defineProps<{
  currentTime: number;
  totalDurationLabel: string;
}>();
</script>

<template>
  <span class="time-pair">
    <span>{{ formatDuration(currentTime) }}</span>
    <span>/</span>
    <span>{{ totalDurationLabel }}</span>
  </span>
</template>

<style scoped>
.time-pair {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--smw-text-secondary);
  font: var(--smw-font-meta);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time-pair span:first-child {
  font-weight: var(--smw-font-weight-regular);
}
</style>
