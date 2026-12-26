<script setup lang="ts">
import SegmentTabs, { type SegmentTabItem } from './SegmentTabs.vue';

defineProps<{
  items: SegmentTabItem[];
  label: string;
  modelValue: string | null;
}>();

defineEmits<{
  select: [id: string | null];
}>();
</script>

<template>
  <div class="settings-navigation">
    <SegmentTabs :items="items" :label="label" :model-value="modelValue" root-class="settings-tabs" @select="$emit('select', $event)" />
  </div>
</template>

<style scoped>
.settings-navigation {
  flex: 0 0 auto;
}

.settings-navigation :deep(.settings-tabs) {
  display: flex;
  flex-wrap: nowrap;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  gap: 4px;
  padding: 5px;
  border: 1px solid var(--smw-border);
  border-radius: var(--smw-overlay-radius, 10px);
  background: transparent;
}

.settings-navigation :deep(.settings-tabs button) {
  flex: 1 0 auto;
  height: 32px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--button-radius, 8px);
  color: var(--smw-text-secondary);
  font: var(--smw-font-control);
}

.settings-navigation :deep(.settings-tabs button:hover) {
  color: var(--smw-text-primary);
  background: var(--smw-bg-hover);
}

.settings-navigation :deep(.settings-tabs button.active) {
  color: var(--smw-text-primary);
  border-color: var(--smw-border);
  background: var(--smw-bg-input);
  box-shadow: 0 1px 3px rgb(0 0 0 / 4%);
}

.settings-navigation :deep(.settings-tabs button.active::after) {
  display: none;
}
</style>
