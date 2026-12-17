<script setup lang="ts">
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { computed, onMounted, onBeforeUnmount, reactive, ref } from 'vue';
import type { PackageSlotContribution } from '../../../packages/plugin-contracts/src/ui-slots';
import type { ConfigField, ConfigSnapshot, ConfigValue } from '../../../packages/plugin-contracts/src/config';
import type { HostPackage } from '../../plugin-host/package-management/packages';
import { getHostPluginConfig, saveHostPluginConfig } from '../../plugin-host/config/access';
import { setConfigPreview } from '../../plugin-host/config/preview';
import RendererSlotConfig from './RendererSlotConfig.vue';
import PackageSettingsFields from './PackageSettingsFields.vue';
import { createPackageSettingsQueue } from './packageSettingsQueue';
import SettingsFoldCard from '../ui-settings/components/SettingsFoldCard.vue';
import PluginPackagePage from '../../components/plugins/PluginPackagePage.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ item: HostPackage; spec: PackageSlotContribution; rendererId?: string; defaultBackgroundSelected?: boolean; selectDefaultBackground?: () => unknown }>();
const inSettings = computed(() => props.spec.slot.startsWith('settings.'));
const useSettingsCard = computed(() => inSettings.value && props.spec.settingsCard === true
  && !props.spec.rendererIds && (props.spec.view === 'config' || props.spec.view === 'page'));
const backgroundImage = computed(() => {
  const encoded = props.rendererId && props.spec.rendererThumbnails?.[props.rendererId];
  return encoded ? `data:image/jpeg;base64,${encoded}` : undefined;
});
const snapshot = ref<ConfigSnapshot>();
const error = ref('');
const queueSave = createPackageSettingsQueue();
const fieldErrors = reactive(new Map<string, string>());
const fields = computed(() => Object.entries(props.item.manifest.configSchema?.fields ?? {})
  .filter(([key, field]) => props.spec.fields?.includes(key) && !(field.type === 'string' && field.secret)));
const orderedFields = computed(() => {
  const byKey = new Map(fields.value);
  return (props.spec.fields ?? []).flatMap(key => {
    const field = byKey.get(key);
    return field ? [[key, field] as [string, ConfigField]] : [];
  });
});
const pendingSelections = reactive(new Map<string, ConfigValue>());
const values = computed(() => ({
  ...snapshot.value?.value,
  ...Object.fromEntries(pendingSelections),
}));
const configDisabled = computed(() => !snapshot.value || !props.item.grants.includes('config.write'));
onMounted(async () => {
  if (props.spec.view !== 'config' || props.spec.rendererIds) return;
  try { snapshot.value = await getHostPluginConfig(ctx, props.item); }
  catch { error.value = '无法读取插件设置'; }
});
const previewOwner = Symbol();
const previewKeys = new Set<string>();
const clearPreview = (key: string) => {
  setConfigPreview(props.item.manifest.id,props.item.revision,key,previewOwner);
  previewKeys.delete(key);
};
onBeforeUnmount(() => { for (const key of previewKeys) clearPreview(key); });
function preview(key: string, value?: number) {
  if (value === undefined) { clearPreview(key); return; }
  const field = orderedFields.value.find(([id])=>id===key)?.[1];
  if (configDisabled.value || pendingSelections.has(key) || field?.type !== 'number' || !field.range ||
    !Number.isFinite(value) || value < (field.minimum ?? -Infinity) || value > (field.maximum ?? Infinity)) return;
  const when = field.range.visibleWhen;
  if (when && values.value[when.key] !== when.equals) return;
  previewKeys.add(key);
  setConfigPreview(props.item.manifest.id,props.item.revision,key,previewOwner,value);
}
async function save(key: string, value: ConfigValue) {
  if (configDisabled.value || pendingSelections.has(key)) return;
  const item = props.item;
  pendingSelections.set(key, value);
  fieldErrors.delete(key);
  try {
    snapshot.value = await queueSave({
      read: () => getHostPluginConfig(ctx, item),
      write: (current, next) => saveHostPluginConfig(ctx, item, current, next),
    }, key, value);
  } catch { fieldErrors.set(key, '此设置保存失败，已恢复原值'); }
  finally { pendingSelections.delete(key); clearPreview(key); }
}
</script>

<template>
  <SettingsFoldCard :enabled="useSettingsCard" :title="spec.label" :initially-open="spec.view === 'config'">
    <template v-if="spec.view === 'default-background'">
      <button v-if="rendererId && spec.rendererIds?.includes(rendererId) && selectDefaultBackground"
        type="button" class="default-background-card" :aria-pressed="Boolean(defaultBackgroundSelected)" @click="selectDefaultBackground()">
        <span class="default-background-picture" aria-hidden="true">
          <img v-if="backgroundImage" :src="backgroundImage" alt="">
        </span>
        {{ spec.label }}
      </button>
    </template>
    <RendererSlotConfig v-else-if="spec.view === 'config' && spec.rendererIds"
      :renderer-id="rendererId" :spec="spec" :item="item" />
    <PluginPackagePage v-else-if="spec.view === 'page'" require-presentation :class="{ 'content-page': spec.slot === 'main.page' }" :auto-size="spec.slot.startsWith('settings.')" :plugin-id="item.manifest.id" :expected-revision="item.revision" />
    <span v-else-if="spec.view === 'label'">{{ spec.label }}</span>
    <PackageSettingsFields v-else-if="(spec.slot === 'settings.tab' || useSettingsCard) && spec.view === 'config'"
      :label="spec.label" :fields="orderedFields" :values="values" :disabled="configDisabled"
      :pending="pendingSelections" :field-errors="fieldErrors"
      :error="error" @change="save" @preview="preview" />
    <section v-else :aria-label="spec.label">
      <h3>{{ spec.label }}</h3>
      <fieldset :disabled="configDisabled">
        <label v-for="[key, field] in fields" :key="key">
          {{ field.title }}
          <input v-if="field.type === 'boolean'" type="checkbox" :checked="Boolean(values[key] ?? field.default)" :disabled="pendingSelections.has(key)" @change="save(key, ($event.target as HTMLInputElement).checked)">
          <select v-else-if="field.type === 'string' && field.options" :value="values[key] ?? field.default" :disabled="pendingSelections.has(key)" @change="save(key, ($event.target as HTMLSelectElement).value)">
            <option v-for="option in field.options" :key="option.id" :value="option.id" :disabled="!option.available">{{ option.name }}</option>
          </select>
          <input v-else-if="field.type === 'number'" type="number" :min="field.minimum" :max="field.maximum" step="any"
            :value="values[key] ?? field.default" :disabled="pendingSelections.has(key)" @change="save(key, ($event.target as HTMLInputElement).valueAsNumber)">
          <input v-else :value="values[key] ?? field.default" :maxlength="field.maxLength" :disabled="pendingSelections.has(key)" @change="save(key, ($event.target as HTMLInputElement).value)">
          <span v-if="fieldErrors.has(key)" role="status">{{ fieldErrors.get(key) }}</span>
        </label>
      </fieldset>
      <p v-if="error" role="status">{{ error }}</p>
    </section>
  </SettingsFoldCard>
</template>

<style scoped>
h3 { font: var(--smw-font-section-title); }
.default-background-card { display:grid; gap:8px; padding:0; border:0; background:none; font: var(--smw-font-control);  color:var(--smw-text-secondary); cursor:pointer; }
.default-background-card[aria-pressed=true] { color:var(--smw-text-primary); font-weight: var(--smw-font-weight-semibold); }
.default-background-picture { display:block; aspect-ratio:1.6; border-radius:7px; overflow:hidden; background:var(--smw-bg-input); }
.default-background-picture img { display:block; width:100%; height:100%; object-fit:cover; }
button[aria-pressed=true] .default-background-card { display:grid; gap:8px; padding:0; border:0; background:none; font: var(--smw-font-control);  color:var(--smw-text-secondary); cursor:pointer; }
.default-background-card[aria-pressed=true] { color:var(--smw-text-primary); font-weight: var(--smw-font-weight-semibold); }
.default-background-picture { outline:2px solid var(--smw-button-primary); outline-offset:2px; }
</style>
