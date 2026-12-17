<script setup lang="ts">
import { LIBRARY_WALL_SEAM_STYLE_LOOKS } from '../../../packages/plugin-contracts/src/paperSwatches';
import { computed, reactive, useId, watch } from 'vue';
import { groupPackageSettingsRows } from './packageSettingsGroups';
import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { ConfigField, ConfigValue, ConfigValues } from '../../../packages/plugin-contracts/src/config';

const props = defineProps<{
  label: string;
  fields: readonly [string, ConfigField][];
  values: Partial<ConfigValues>;
  disabled: boolean;
  pending?: ReadonlyMap<string, ConfigValue>;
  fieldErrors?: ReadonlyMap<string, string>;
  error?: string;
}>();
const emit = defineEmits<{ change: [key: string, value: ConfigValue]; preview: [key: string, value?: number] }>();
const draft = reactive<Partial<Record<string,number>>>({});
const id = useId();
const booleanOptions = computed(() => readSetting('locale') === 'zh-CN'
  ? [{ value: true, label: '开启', disabled: false, swatch: undefined }, { value: false, label: '关闭', disabled: false, swatch: undefined }]
  : [{ value: true, label: 'On', disabled: false, swatch: undefined }, { value: false, label: 'Off', disabled: false, swatch: undefined }]);
const rows = computed(() => props.fields.map(([key, field]) => ({
  key, field, value: draft[key] ?? props.values[key] ?? field.default,
  cards: field.type === 'string' ? field.choiceCards : undefined,
  cardsDisabled: field.type === 'string' && field.choiceCards?.disabledWhen
    ? (props.values[field.choiceCards.disabledWhen.key] ?? props.fields.find(([k]) => k === field.choiceCards?.disabledWhen?.key)?.[1].default) === field.choiceCards.disabledWhen.equals
    : false,
  options: field.type === 'boolean' ? booleanOptions.value
    : field.type === 'string' ? field.options?.map(option => ({ value: option.id, label: option.name, disabled: !option.available, swatch: option.swatch ? LIBRARY_WALL_SEAM_STYLE_LOOKS[option.swatch] : undefined }))
    : undefined,
})));
const groups = computed(() => groupPackageSettingsRows(rows.value,props.values));
watch(() => groups.value.flatMap(group => group.items.map(row => row.key)), visible => {
  for (const key of Object.keys(draft)) if (!visible.includes(key)) resetPreview(key);
});
function previewNumber(key: string, event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber;
  if (!Number.isFinite(value)) return;
  draft[key] = value;
  emit('preview',key,value);
}
function resetPreview(key: string) {
  if (!(key in draft)) return;
  delete draft[key];
  emit('preview',key,undefined);
}
function setNumber(key: string, event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.validity.valid && Number.isFinite(input.valueAsNumber)) emit('change', key, input.valueAsNumber);
  delete draft[key];
}
</script>

<template>
  <section class="settings-section package-settings-fields" :aria-label="label">
    <div v-for="group in groups" :key="group.key" class="setting-group" role="group" :aria-labelledby="id + '-' + group.key">
      <template v-for="row in group.items" :key="row.key">
        <p :id="id + '-' + row.key" :class="{ 'package-config-subheading': row.key !== group.key }">{{ row.field.title }}</p>
        <p v-if="row.cardsDisabled && row.cards?.disabledHint" class="package-choice-hint">{{ row.cards.disabledHint }}</p>
        <div v-if="row.cards && row.options?.length" class="package-choice-cards" :class="{ 'is-disabled': row.cardsDisabled }">
          <label v-for="option in row.options" :key="String(option.value)" class="package-choice-card">
            <input type="radio" :name="id + '-' + row.key" :checked="row.value === option.value"
              :disabled="disabled || pending?.has(row.key) || row.cardsDisabled || option.disabled" @change="emit('change', row.key, option.value)">
            <span aria-hidden="true" class="package-choice-picture"
              :style="{ background: option.swatch?.surface, color: option.swatch?.ink ?? undefined }">{{ row.cards.glyph }}</span>
            <span>{{ option.label }}</span>
          </label>
        </div>
        <div v-else-if="row.options?.length" class="option-list">
          <label v-for="option in row.options" :key="String(option.value)" class="option-row">
            <input type="radio" :name="id + '-' + row.key" :checked="row.value === option.value"
              :disabled="disabled || pending?.has(row.key) || option.disabled" @change="emit('change', row.key, option.value)">
            {{ option.label }}
          </label>
        </div>
        <div v-else-if="row.field.type === 'number' && row.field.range" class="package-config-range">
          <input type="range" :aria-labelledby="id + '-' + row.key" :min="row.field.minimum" :max="row.field.maximum"
            :step="row.field.range.step ?? 'any'" :value="row.value" :disabled="disabled || pending?.has(row.key)"
            :aria-valuetext="row.field.range.unit === 'percent' ? String(row.value) + '%' : undefined"
            @input="previewNumber(row.key,$event)" @change="setNumber(row.key,$event)"
            @pointercancel="resetPreview(row.key)" @blur="resetPreview(row.key)">
          <output aria-hidden="true">{{ row.value }}{{ row.field.range.unit === 'percent' ? '%' : '' }}</output>
        </div>
        <input v-else-if="row.field.type === 'number'" class="package-config-input" type="number" step="any"
          :aria-labelledby="id + '-' + row.key" :min="row.field.minimum" :max="row.field.maximum"
          :value="row.value" :disabled="disabled || pending?.has(row.key)" @change="setNumber(row.key, $event)">
        <input v-else-if="row.field.type === 'string'" class="package-config-input"
          :aria-labelledby="id + '-' + row.key" :maxlength="row.field.maxLength" :value="row.value"
          :disabled="disabled || pending?.has(row.key)" @change="emit('change', row.key, ($event.target as HTMLInputElement).value)">
        <p v-if="fieldErrors?.has(row.key)" role="status" class="package-config-error">{{ fieldErrors.get(row.key) }}</p>
      </template>
    </div>
    <p v-if="error" role="status" class="package-config-error">{{ error }}</p>
  </section>
</template>

<style scoped>
.package-settings-fields, .setting-group { display: grid; }
.package-settings-fields { gap: 12px; }
.setting-group { gap: 8px; }
.setting-group > p, .package-config-error { margin: 0; color: var(--smw-text-body); }
.option-row:has(input:disabled) { cursor: default; opacity: .65; }
.package-config-range { display:flex; align-items:center; gap:12px; min-height:36px; }
.package-config-range input { flex:1; min-width:0; accent-color:var(--smw-button-primary); }
.package-config-range output { min-width:4ch; text-align:right; font-variant-numeric:tabular-nums; }
.package-config-input {
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  min-height: 36px;
  padding: 8px 12px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  background: var(--smw-bg-input);
  color: var(--smw-text-body);
  font: var(--smw-font-control);
}
.package-config-input:focus-visible {
  outline: 2px solid var(--smw-button-primary);
  outline-offset: 2px;
}
.package-choice-cards {
  --bg-color: var(--smw-bg-panel);
  --text-primary: var(--smw-text-body);
  --text-accent: var(--smw-button-primary);
  --text-secondary: var(--smw-text-muted,var(--smw-text-body));
  display:grid; grid-template-columns:repeat(auto-fill,minmax(76px,1fr)); gap:12px 10px;
}
.package-choice-cards.is-disabled { opacity:.45; }
.package-choice-card { position:relative; display:grid; gap:5px; color:var(--smw-text-body); text-align:center; font-size:12px; cursor:pointer; }
.package-choice-card:has(:disabled) { cursor:default; }
.package-choice-card > input { position:absolute; width:1px; height:1px; opacity:0; }
.package-choice-picture { display:grid; place-items:center; border:1px solid var(--smw-border); border-radius:8px; min-height:58px; font-size:17px; font-weight:800; }
.package-choice-card:has(:checked) .package-choice-picture { outline:2px solid currentColor; outline-offset:1px; }
.package-choice-card:has(:focus-visible) .package-choice-picture { outline:2px solid var(--smw-button-primary); outline-offset:2px; }
.setting-group > .package-config-subheading { margin-top: 4px; padding-top: 10px; border-top: 1px solid var(--smw-border); }
.setting-group > .package-choice-hint { font-size:12px; opacity:.7; }
</style>
