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
  rootClass: 'settings-tabs',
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
.settings-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 30px;
  overflow: visible;
}

.settings-tabs button {
  position: relative;
  padding: 0;
  border: 0;
  color: var(--smw-text-body);
  background: transparent;
  white-space: nowrap;
  cursor: pointer;
  font: var(--smw-font-control);
}

.settings-tabs button.active {
  color: var(--smw-button-primary);
  font-weight: var(--smw-font-weight-semibold);
}

.settings-tabs button.active::after {
  position: absolute;
  right: 0;
  bottom: -1px;
  left: 0;
  height: 2px;
  border-radius: 999px;
  background: var(--smw-button-primary);
  content: "";
}

.settings-tabs button {
  height: 34px;
}
</style>
