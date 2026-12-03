<script setup lang="ts">
import { computed, ref } from 'vue';
import type { PackageSlotContribution } from '../../../packages/plugin-contracts/src/ui-slots';
import type { HostPackage } from '../../plugin-host/package-management/packages';
import type { PluginConfigValue } from '../../types/plugin';
import { useLyricsRendererSettings } from '../lyrics-renderers/useSettings';

const props = defineProps<{ rendererId?: string; spec: PackageSlotContribution; item: HostPackage }>();
const { activeRenderer, activeRendererConfig, saveLyricsRendererConfig } = useLyricsRendererSettings();
const fields = computed(() => {
  if (props.rendererId !== activeRenderer.value?.id || !props.rendererId?.startsWith(props.item.manifest.id + '.')
      || !props.spec.rendererIds?.includes(props.rendererId)) return [];
  return (props.spec.fields ?? []).flatMap(key => {
    const field = activeRenderer.value?.configSchema?.fields.find(entry => entry.key === key);
    return field ? [field] : [];
  });
});
const busy = ref(false);
const error = ref('');
async function save(key: string, value: PluginConfigValue) {
  if (!props.rendererId || busy.value || !fields.value.some(field => field.key === key)) return;
  busy.value = true;
  error.value = '';
  try { await saveLyricsRendererConfig(props.rendererId, { ...activeRendererConfig.value, [key]: value }); }
  catch { error.value = '无法保存插件设置'; }
  finally { busy.value = false; }
}
</script>

<template>
  <section v-if="fields.length" class="shared-settings" :aria-label="spec.label">
    <h3>{{ spec.label }}</h3>
    <div class="setting-group">
      <label v-for="field in fields" :key="field.key" class="setting-row">
        <span>{{ field.label }}</span>
        <select v-if="field.options" :disabled="busy" :value="activeRendererConfig[field.key] ?? field.defaultValue"
          @change="save(field.key, ($event.target as HTMLSelectElement).value)">
          <option v-for="option in field.options" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <input v-else-if="typeof field.defaultValue === 'boolean'" type="checkbox" role="switch" :disabled="busy"
          :checked="Boolean(activeRendererConfig[field.key] ?? field.defaultValue)" @change="save(field.key, ($event.target as HTMLInputElement).checked)">
        <input v-else-if="typeof field.defaultValue === 'number'" type="number" :disabled="busy"
          :min="field.min" :max="field.max" :step="field.step ?? 'any'"
          :value="activeRendererConfig[field.key] ?? field.defaultValue" @change="save(field.key, ($event.target as HTMLInputElement).valueAsNumber)">
        <input v-else :disabled="busy" :value="activeRendererConfig[field.key] ?? field.defaultValue"
          @change="save(field.key, ($event.target as HTMLInputElement).value)">
      </label>
    </div>
    <p v-if="error" role="status">{{ error }}</p>
  </section>
</template>

<style scoped>
@import '../settings-lyrics-ui/components/lyricsSharedSettings.css';
</style>
