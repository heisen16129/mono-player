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
  rootClass: 'lyrics-provider-tabs',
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
.lyrics-provider-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  padding: 0;
}

.lyrics-provider-tabs {
  gap: 22px;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 12px 16px 4px;
  border-bottom: 1px solid var(--smw-border-soft);
  scrollbar-width: thin;
}

.lyrics-provider-tabs button {
  position: relative;
  flex: 0 0 auto;
  min-height: 30px;
  padding: 0;
  border: 0;
  color: var(--smw-text-secondary);
  background: transparent;
  font: var(--smw-font-control);
  white-space: nowrap;
  cursor: pointer;
}

.lyrics-provider-tabs button.active {
  color: var(--smw-text-primary);
  font-weight: var(--smw-font-weight-semibold);
}

.lyrics-provider-tabs button.active::after {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 3px;
  border-radius: 999px;
  background: var(--smw-accent-blue, #2f7df6);
  content: "";
}

.lyrics-provider-tabs button:disabled {
  cursor: default;
  opacity: 0.42;
}
</style>
