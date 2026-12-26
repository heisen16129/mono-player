<script setup lang="ts">
import { computed, useId } from 'vue';
import { RotateCcw } from '@lucide/vue';
import { settingsText } from '../../ui-language/settingsText';

const props = defineProps<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue?: string | number;
  defaultValue: number;
  deferred?: boolean;
}>();
const emit = defineEmits<{ change: [value: number]; preview: [value: number]; cancel: [] }>();
const id = useId();
const fill = computed(() => {
  const range = props.max - props.min;
  return (range > 0 ? Math.max(0, Math.min(100, (props.value - props.min) / range * 100)) : 0) + '%';
});
function input(event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber;
  if (!Number.isFinite(value)) return;
  if (props.deferred) emit('preview', value);
  else emit('change', value);
}
</script>

<template>
  <div class="appearance-slider">
    <label :for="id">{{ label }}</label>
    <input :id="id" type="range" :min="min" :max="max" :step="step ?? 'any'" :value="value"
      :aria-valuetext="displayValue?.toString()" :style="{ '--fill': fill }" @input="input" @change="deferred && emit('change', ($event.target as HTMLInputElement).valueAsNumber)"
      @pointercancel="deferred && emit('cancel')" @blur="deferred && emit('cancel')" @keydown.esc="deferred && emit('cancel')">
    <output :for="id">{{ displayValue ?? value }}</output>
    <button type="button" :aria-label="settingsText('reset') + ' ' + label" :disabled="value === defaultValue"
      @click="emit('change', defaultValue)">
      <RotateCcw :size="12" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.appearance-slider {
  display: grid;
  grid-template-columns: minmax(55px, .8fr) minmax(26px, 1fr) minmax(36px, auto) 24px;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 42px;
  box-sizing: border-box;
  padding: 6px 9px;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
  font: var(--smw-font-control);
}
label { overflow-wrap: anywhere; }
input {
  appearance: none;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 8px;
  margin: 0;
  border: 1px solid var(--smw-border);
  border-radius: 999px;
  background: linear-gradient(to right, var(--smw-button-primary) 0 var(--fill), var(--smw-bg-panel) var(--fill) 100%);
  cursor: pointer;
}
input::-webkit-slider-thumb { appearance: none; width: 15px; height: 15px; border: 0; border-radius: 50%; background: var(--smw-button-primary); }
input::-moz-range-thumb { width: 15px; height: 15px; border: 0; border-radius: 50%; background: var(--smw-button-primary); }
output { text-align: end; font-variant-numeric: tabular-nums; }
button {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--smw-border);
  border-radius: 50%;
  color: var(--smw-text-secondary);
  background: var(--smw-bg-input);
}
button:not(:disabled):hover { border-color: var(--smw-button-primary); cursor: pointer; }
button:disabled { opacity: .55; }
:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
</style>