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
  rootClass: 'provider-tabs',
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
.provider-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  padding: 0;
}

.provider-tabs button {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 12px;
  border: 1px solid var(--smw-border);
  border-radius: 999px;
  color: var(--smw-text-primary);
  background: var(--smw-bg-input);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.provider-tabs button.active {
  border-color: transparent;
  color: #fff;
  background: var(--smw-button-primary);
}

.provider-tabs button.disabled,
.provider-tabs button:disabled {
  color: var(--smw-text-secondary);
  cursor: default;
  opacity: 0.68;
}
</style>
