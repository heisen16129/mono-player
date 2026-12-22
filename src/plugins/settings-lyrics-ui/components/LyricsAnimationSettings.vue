<script setup lang="ts">
import { translations } from "../../ui-language/translations";
import SettingsColorSwatch from '../../../components/settings/SettingsColorSwatch.vue';
import SettingsOptionSelect from '../../../components/settings/SettingsOptionSelect.vue';
import LyricsImageSettings from './LyricsImageSettings.vue';
import { computed, reactive, watch } from 'vue';
import { useLyricsRendererSettings } from '../../lyrics-renderers/useSettings';
import type { PluginConfigValue } from '../../../types/plugin';
import { SlotOutlet } from '../../ui-slots/renderer';
import { lyricsAnimationSectionsSlot } from '../registerStyleTab';
const props = defineProps<{ backgroundOnly?: boolean; tabFields?: readonly string[];
  configure: (key: string, value: PluginConfigValue) => Promise<void>;
  preview?: (key: string, value: PluginConfigValue) => void }>();
const { activeRenderer, activeRendererConfig } = useLyricsRendererSettings();
const imageSettings = computed(() => props.backgroundOnly ? undefined : activeRenderer.value?.imageSettings);
const controls = computed(() => imageSettings.value?.controls ?? []);
const rendererText = computed(() => translations.scope(activeRenderer.value?.id ?? ''));
const schemaFields = computed(() => (activeRenderer.value?.configSchema?.fields ?? []).map(field => ({
  ...field, label: rendererText.value.t(`field.${field.key}`, field.label),
})));
const classic = computed(() => activeRenderer.value?.id === 'classic');
const expandedSettings = computed(() => activeRenderer.value?.expandedSettings ?? false);
const customSettings = computed(() => props.backgroundOnly ? undefined : activeRenderer.value?.animationSettingsComponent);
const customImageLayout = computed(() => customSettings.value && activeRenderer.value?.animationSettingsOwnsImageLayout);
const stockControls = computed(() => customImageLayout.value ? [] : controls.value);
const replacedFields = computed(() => new Set(customSettings.value ? activeRenderer.value?.animationSettingsFields ?? [] : []));
const customFields = computed(() => schemaFields.value.filter(field => replacedFields.value.has(field.key)));
const customImageGroups = computed(() => customImageLayout.value ? [...new Set(controls.value.map(control => control.group))] : []);
const fields = computed(() => {
  const entries = schemaFields.value.filter(field =>
    props.backgroundOnly ? field.placement === 'background' : field.placement !== 'background' && !props.tabFields?.includes(field.key));
  const visibleEntries = entries.filter(field => !replacedFields.value.has(field.key) && !controls.value.some(control => control.source?.key === field.key));
  const order = props.backgroundOnly ? undefined : activeRenderer.value?.animationFields;
  return order ? order.flatMap(key => visibleEntries.filter(field => field.key === key)) : visibleEntries;
});
const groups = computed(() => {
  const byName = new Map<string, typeof fields.value>();
  for (const field of fields.value) {
    const condition = field.visibleWhen;
    if (condition && (activeRendererConfig.value[condition.key]
      ?? schemaFields.value.find(candidate => candidate.key === condition.key)?.defaultValue) !== condition.equals) continue;
    const name = field.group ?? '';
    const entries = byName.get(name) ?? [];
    entries.push(field);
    byName.set(name, entries);
  }
  for (const control of stockControls.value) if (!byName.has(control.group)) byName.set(control.group, []);
  return [...byName];
});
const drafts = reactive<Record<string, number>>({});
watch(activeRenderer, () => {
  for (const key of Object.keys(drafts)) delete drafts[key];
});
function sliderProgress(value: number, min: number, max: number) {
  return Math.max(0, Math.min(100, (value - min) / (max - min) * 100)) + '%';
}
async function commitSlider(key: string, value: number) {
  await props.configure(key, value);
  if (drafts[key] === value) delete drafts[key];
}
</script>

<template>
 <div class="style-tab-panel">
<SlotOutlet v-if="!backgroundOnly" :name="lyricsAnimationSectionsSlot" :slot-props="{ rendererId: activeRenderer?.id, config: activeRendererConfig, configure }" />
<component v-if="customSettings" :is="customSettings" :key="activeRenderer?.id"
  :config="activeRendererConfig" :tab-fields="tabFields" :fields="customFields" :image-groups="customImageGroups"
  :configure="configure" :preview="preview">
  <template v-if="customImageLayout" #images="{ group }">
    <template v-for="control in controls.filter(item => item.group === group)" :key="control.label">
      <LyricsImageSettings v-if="imageSettings && activeRenderer && (!control.enabledBy || activeRendererConfig[control.enabledBy])"
        :package-id="imageSettings.packageId" :style-key="imageSettings.styleKey" :renderer-id="activeRenderer.id"
        :control="control" :source-field="schemaFields.find(field => field.key === control.source?.key)" :configure="configure" />
    </template>
  </template>
</component>
<template v-for="([name, entries]) in groups" :key="activeRenderer?.id + ':' + name">
<details
  class="lyrics-settings-card" :open="expandedSettings || !name || name === '歌词动画'">
<summary>{{ backgroundOnly ? '样式自带背景' : name || (classic ? 'Mono · 双栏歌词' : rendererText.t('name', activeRenderer?.name ?? '')) }}</summary>
<div class="group">
<template v-for="control in stockControls.filter(item => item.group === name && !item.enabledBy)" :key="control.label">
  <LyricsImageSettings v-if="imageSettings && activeRenderer" :key="activeRenderer.id"
    :package-id="imageSettings.packageId" :style-key="imageSettings.styleKey" :renderer-id="activeRenderer.id" :control="control"
    :source-field="schemaFields.find(field => field.key === control.source?.key)" :configure="configure" />
</template>
<template v-for="field in entries" :key="field.key">
<div v-if="expandedSettings && field.type === 'radio' && field.options" class="row">
  <span>{{ field.label }}</span>
  <div class="inline-options mode-options" role="group" :aria-label="field.label">
    <button v-for="option in field.options" :key="option.value" type="button"
      :aria-pressed="activeRendererConfig[field.key] === option.value"
      @click="configure(field.key, option.value)">{{ option.label }}</button>
  </div>
</div>
<div v-else-if="field.type === 'radio' && field.options" class="row mode-options" role="group" :aria-label="field.label">
  <button v-for="option in field.options" :key="option.value" type="button"
    :aria-pressed="activeRendererConfig[field.key] === option.value"
    @click="configure(field.key, option.value)">{{ option.label }}</button>
</div>
<div v-else-if="field.type === 'color'" class="row color-row">
  <SettingsColorSwatch :label="field.label" :value="String(activeRendererConfig[field.key] ?? field.defaultValue)"
    @change="configure(field.key, $event)" />
  <span>{{ field.label }}<small>{{ String(activeRendererConfig[field.key] ?? field.defaultValue).toUpperCase() }}</small></span>
</div>
<component :is="field.options ? 'div' : 'label'" v-else class="row" :class="{ 'slider-row': field.type === 'range' || (field.type === 'number' && field.min != null && field.max != null) }"><template v-if="field.type === 'range' || (field.type === 'number' && field.min != null && field.max != null)">
  <span>{{ field.label }} <small>{{ drafts[field.key] ?? activeRendererConfig[field.key] ?? field.defaultValue }}</small></span>
  <input type="range" :min="field.min" :max="field.max" :step="field.step"
    :value="drafts[field.key] ?? Number(activeRendererConfig[field.key] ?? field.defaultValue)"
    :style="{ '--progress': sliderProgress(drafts[field.key] ?? Number(activeRendererConfig[field.key] ?? field.defaultValue), field.min ?? 0, field.max ?? 100) }"
    @input="drafts[field.key] = ($event.target as HTMLInputElement).valueAsNumber"
    @change="commitSlider(field.key, ($event.target as HTMLInputElement).valueAsNumber)">
</template><template v-else><span>{{field.label}}</span><input v-if="field.type==='checkbox'||field.type==='switch'" type="checkbox" role="switch" :checked="Boolean(activeRendererConfig[field.key])" @change="configure(field.key,($event.target as HTMLInputElement).checked)"><SettingsOptionSelect v-else-if="field.options" class="field-select" :label="field.label"
  :options="field.options.map(option => ({ id: option.value, name: option.label }))"
  :value="String(activeRendererConfig[field.key] ?? field.defaultValue ?? '')" @change="configure(field.key, $event)" /><input v-else :type="field.type==='number'?'number':'text'" :min="field.min" :max="field.max" :step="field.step" :value="activeRendererConfig[field.key] as string|number" @change="configure(field.key,field.type==='number'?Number(($event.target as HTMLInputElement).value):($event.target as HTMLInputElement).value)"></template></component>
<template v-for="control in stockControls.filter(item => item.group === name && item.enabledBy === field.key)" :key="control.label">
  <LyricsImageSettings v-if="imageSettings && activeRenderer && activeRendererConfig[field.key]" :key="activeRenderer.id"
    :package-id="imageSettings.packageId" :style-key="imageSettings.styleKey" :renderer-id="activeRenderer.id" :control="control"
    :source-field="schemaFields.find(item => item.key === control.source?.key)" :configure="configure" />
</template>
</template></div></details>
</template>
<p v-if="!backgroundOnly && !groups.length && !customSettings" class="hint">此样式没有提供额外的动画设置。</p>
 </div>
</template>

<style scoped>
@import './lyricsSlider.css';
.style-tab-panel { display: grid; gap: 16px; }
.inline-options { display: flex; flex-wrap: wrap; gap: 4px; }
.inline-options { padding: 3px; border-radius: 8px; background: var(--smw-bg-input); }
.inline-options button { padding-inline: 10px; min-width: 32px; white-space: nowrap; }
.hint{font: var(--smw-font-caption);color:var(--smw-text-secondary)}
.row{padding:16px;font: var(--smw-font-body);min-width:0}.row:not(.slider-row){display:flex;align-items:center;justify-content:space-between;gap:14px}
.row.color-row:not(.slider-row) { justify-content: flex-start; gap: 10px; }
.row+.row{border-top:1px solid var(--smw-border)}
.row span{display:grid;gap:5px}.row small{color:var(--smw-text-secondary)}
.row.slider-row{justify-content:stretch;padding:12px 15px}.row.slider-row small{font: var(--smw-font-caption);}
.row input[role=switch]{appearance:none;flex:none;width:36px;height:20px;margin:0;border:1px solid var(--smw-border);border-radius:999px;background:var(--smw-bg-selected);cursor:pointer;display:grid;align-items:center;padding:2px}.row input[role=switch]::before{content:'';width:14px;height:14px;border-radius:50%;background:var(--smw-text-secondary);transition:transform .2s ease}.row input[role=switch]:checked{background:var(--smw-button-primary)}.row input[role=switch]:checked::before{transform:translateX(16px);background:white}
.row select,.row input:not([type=checkbox]):not([type=range]){max-width:55%;padding:6px 8px;border:1px solid var(--smw-border);border-radius:7px;background:var(--smw-bg-input);color:inherit;font:inherit}
.group{border:1px solid var(--smw-border);background:var(--smw-bg-panel);border-radius:13px;overflow:hidden}
.row.mode-options { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 4px; }
.mode-options button { padding: 6px 0; border: 1px solid transparent; border-radius: 6px; background: transparent; color: inherit; font: var(--smw-font-control); cursor: pointer; }
.mode-options button[aria-pressed=true] { border-color: var(--smw-border); background: var(--smw-bg-selected); }
.row .field-select { width: 55%; }
</style>
