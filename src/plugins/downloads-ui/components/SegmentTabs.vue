<script setup lang="ts">
import SegmentTabButton from './SegmentTabButton.vue';

export interface SegmentTabItem {
  disabled?: boolean;
  id: string | null;
  label: string;
}

withDefaults(defineProps<{
  items: SegmentTabItem[];
  label: string;
  modelValue: string | null;
  rootClass?: string;
}>(), {
  rootClass: 'download-tabs',
});

defineEmits<{
  select: [id: string | null];
}>();
</script>

<template>
  <nav :class="rootClass" :aria-label="label">
    <SegmentTabButton
      v-for="item in items"
      :key="item.id ?? '__all__'"
      :active="modelValue === item.id"
      :item="item"
      @select="$emit('select', $event)"
    />
  </nav>
</template>

<style scoped>
.download-tabs {
  display: flex;
  gap: 26px;
  align-items: center;
  min-height: 36px;
  padding: 0 0 14px;
}

.download-tabs button {
  position: relative;
  height: 30px;
  padding: 0 0 4px;
  border: 0;
  color: var(--smw-text-secondary);
  background: transparent;
  font: var(--smw-font-control);
  cursor: pointer;
}

.download-tabs button.active {
  color: var(--smw-text-primary);
  font-weight: var(--smw-font-weight-semibold);
}

.download-tabs button.active::after {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  border-radius: 999px;
  background: var(--smw-button-primary);
  content: "";
}
</style>
