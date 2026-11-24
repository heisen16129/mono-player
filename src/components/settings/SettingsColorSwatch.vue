<script setup lang="ts">
defineProps<{ value: string; label: string; displayColor?: string }>();
const emit = defineEmits<{ input: [color: string]; change: [color: string] }>();
</script>

<template>
  <span class="color-swatch" :style="{ backgroundColor: displayColor || value }">
    <input
      type="color"
      :value="value"
      :aria-label="label"
      @input="emit('input', ($event.target as HTMLInputElement).value)"
      @change="emit('change', ($event.target as HTMLInputElement).value)"
    />
  </span>
</template>

<style scoped>
.color-swatch {
  position: relative;
  display: inline-block;
  box-sizing: border-box;
  flex: none;
  width: 48px;
  aspect-ratio: 8 / 5;
  border: 1px solid var(--smw-border);
  border-radius: 7px;
}
.color-swatch input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.color-swatch:has(input:focus-visible) {
  outline: 2px solid var(--smw-button-primary);
  outline-offset: 2px;
}
</style>
