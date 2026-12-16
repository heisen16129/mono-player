<script setup lang="ts">
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { computed, onMounted, ref } from 'vue';
import type { PackageSlotContribution } from '../../../packages/plugin-contracts/src/ui-slots';
import type { ConfigSnapshot, ConfigValue } from '../../../packages/plugin-contracts/src/config';
import type { HostPackage } from '../../plugin-host/package-management/packages';
import { getHostPluginConfig, saveHostPluginConfig } from '../../plugin-host/config/access';
import RendererSlotConfig from './RendererSlotConfig.vue';
import PluginPackagePage from '../../components/plugins/PluginPackagePage.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ item: HostPackage; spec: PackageSlotContribution; rendererId?: string; defaultBackgroundSelected?: boolean; selectDefaultBackground?: () => unknown }>();
const backgroundImage = computed(() => {
  const encoded = props.rendererId && props.spec.rendererThumbnails?.[props.rendererId];
  return encoded ? `data:image/jpeg;base64,${encoded}` : undefined;
});
const snapshot = ref<ConfigSnapshot>();
const error = ref('');
const saving = ref(false);
const fields = computed(() => Object.entries(props.item.manifest.configSchema?.fields ?? {})
  .filter(([key, field]) => props.spec.fields?.includes(key) && !(field.type === 'string' && field.secret)));
onMounted(async () => {
  if (props.spec.view !== 'config' || props.spec.rendererIds) return;
  try { snapshot.value = await getHostPluginConfig(ctx, props.item); }
  catch { error.value = '无法读取插件设置'; }
});
async function save(key: string, value: ConfigValue) {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const current = await getHostPluginConfig(ctx, props.item);
    snapshot.value = await saveHostPluginConfig(ctx, props.item, current, { ...current.value, [key]: value });
  } catch { error.value = '无法保存插件设置'; }
  finally { saving.value = false; }
}
</script>

<template>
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
  <section v-else :aria-label="spec.label">
    <h3>{{ spec.label }}</h3>
    <fieldset :disabled="!snapshot || saving || !item.grants.includes('config.write')">
      <label v-for="[key, field] in fields" :key="key">
        {{ field.title }}
        <input v-if="field.type === 'boolean'" type="checkbox" :checked="Boolean(snapshot?.value[key] ?? field.default)" @change="save(key, ($event.target as HTMLInputElement).checked)">
        <select v-else-if="field.type === 'string' && field.options" :value="snapshot?.value[key] ?? field.default" @change="save(key, ($event.target as HTMLSelectElement).value)">
          <option v-for="option in field.options" :key="option.id" :value="option.id" :disabled="!option.available">{{ option.name }}</option>
        </select>
        <input v-else-if="field.type === 'number'" type="number" :min="field.minimum" :max="field.maximum" step="any"
          :value="snapshot?.value[key] ?? field.default" @change="save(key, ($event.target as HTMLInputElement).valueAsNumber)">
        <input v-else :value="snapshot?.value[key] ?? field.default" :maxlength="field.maxLength" @change="save(key, ($event.target as HTMLInputElement).value)">
      </label>
    </fieldset>
    <p v-if="error" role="status">{{ error }}</p>
  </section>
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
