<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId } from 'vue';
import type { PluginConfig, PluginConfigField, PluginConfigValue } from '../../../types/plugin';
import LyricsSettingSlider from './LyricsSettingSlider.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  config: PluginConfig;
  fields: readonly PluginConfigField[];
  tabFields?: readonly string[];
  title: string;
  configure: (key: string, value: PluginConfigValue) => Promise<void>;
  preview?: (key: string, value: PluginConfigValue) => void;
}>();
const id = useId();
const open = ref(true);
const saving = ref(false);
const draft = ref<{ key: string; value: number }>();
const fields = computed(() => props.fields.filter(field => !props.tabFields?.includes(field.key)));
const ranges = computed(() => fields.value.filter(field => field.type === 'range'));
const switches = computed(() => fields.value.filter(field => field.type === 'switch'));

function valueOf(field: PluginConfigField) {
  return draft.value?.key === field.key ? draft.value.value : props.config[field.key] ?? field.defaultValue;
}
function cancelPreview() {
  if (draft.value) props.preview?.(draft.value.key, undefined);
  draft.value = undefined;
}
onBeforeUnmount(cancelPreview);

function previewRange(key: string, value: number) {
  if (draft.value?.key !== key) cancelPreview();
  draft.value = { key, value };
  props.preview?.(key, value);
}
function toggle() {
  if (open.value && !saving.value) cancelPreview();
  open.value = !open.value;
}
async function save(key: string, value: PluginConfigValue) {
  if (saving.value) return;
  saving.value = true;
  try { await props.configure(key, value); }
  finally {
    cancelPreview();
    saving.value = false;
  }
}
</script>

<template>
  <details v-show="fields.length" class="lyrics-settings-card" :open="open">
    <summary :aria-expanded="open" :aria-controls="id" @click.prevent="toggle">{{ title }}</summary>
    <fieldset :id="id" class="appearance-rows" :disabled="saving">
      <LyricsSettingSlider v-for="field in ranges" :key="field.key" :label="field.label"
        :min="field.min ?? 0" :max="field.max ?? 100" :step="field.step" :value="Number(valueOf(field))"
        :default-value="Number(field.defaultValue)" deferred
        @preview="value => previewRange(field.key, value)" @cancel="!saving && cancelPreview()"
        @change="value => save(field.key, value)" />
      <div v-if="switches.length" class="appearance-switches">
        <button v-for="field in switches" :key="field.key" type="button" role="switch"
          :aria-checked="Boolean(valueOf(field))" @click="save(field.key, !valueOf(field))">{{ field.label }}</button>
      </div>
    </fieldset>
  </details>
</template>

<style scoped>
.appearance-rows, .appearance-switches { display: grid; gap: 8px; min-width: 0; }
.appearance-switches { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.appearance-switches > button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
  min-height: 39px;
  padding: 6px 11px;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
  color: var(--smw-text-primary);
  text-align: start;
  font: var(--smw-font-control);
  cursor: pointer;
}
.appearance-switches > button:last-child:nth-child(odd) { grid-column: 1 / -1; }
.appearance-switches > button::after {
  content: '';
  flex: 0 0 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--smw-text-secondary);
}
.appearance-switches > button[aria-checked="true"] { background: var(--smw-bg-selected); }
.appearance-switches > button[aria-checked="true"]::after { background: var(--smw-button-primary); }
.appearance-switches > button:hover { background: var(--smw-bg-hover); }
.appearance-switches > button:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
@container (max-width: 260px) {
  .appearance-switches { grid-template-columns: minmax(0, 1fr); }
}
fieldset { min-inline-size: 0; padding: 0; border: 0; }
</style>