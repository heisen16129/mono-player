<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { usePluginContext } from '../../plugins/remote-client/vue';
import type {} from '../../plugins/color-picker';

const props = defineProps<{ value: string; label: string; displayColor?: string }>();
const emit = defineEmits<{ input: [color: string]; change: [color: string] }>();
const picker = usePluginContext()['mono.color-picker'];
const selection = shallowRef<{ anchor: HTMLButtonElement; color: string }>();
const swatch = computed(() => props.displayColor || props.value);
function open(event: MouseEvent) {
  selection.value = { anchor: event.currentTarget as HTMLButtonElement, color: swatch.value };
}
</script>

<template>
  <button type="button" class="color-swatch" :style="{ backgroundColor: swatch }" :aria-label="label"
    aria-haspopup="dialog" :aria-expanded="Boolean(selection)" @click="open" />
  <component v-if="selection" :is="picker.component" :title="label" :anchor="selection.anchor" :color="selection.color"
    @preview="emit('input', $event)" @commit="emit('change', $event)" @close="selection = undefined" />
</template>

<style scoped>
.color-swatch {
  position: relative;
  display: inline-block;
  box-sizing: border-box;
  flex: none;
  width: 48px;
  aspect-ratio: 8 / 5;
  padding: 0;
  border: 1px solid var(--smw-border);
  border-radius: 7px;
  cursor: pointer;
}
.color-swatch:focus-visible {
  outline: 2px solid var(--smw-button-primary);
  outline-offset: 2px;
}
</style>
