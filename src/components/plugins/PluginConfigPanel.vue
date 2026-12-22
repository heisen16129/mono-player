<script setup lang="ts">
import SettingsOptionSelect from '../settings/SettingsOptionSelect.vue';
import { usePluginContext } from '../../plugins/remote-client/vue';
const ctx = usePluginContext();
import { settingsText } from '../../plugins/ui-language/settingsText';
import { translations } from '../../plugins/ui-language/translations';
import { computed,onMounted,onScopeDispose,ref,shallowRef } from 'vue';
import type { ConfigSnapshot,ConfigValues } from '../../../packages/plugin-contracts/src/config';
import type { HostPackage } from '../../plugin-host/package-management/packages';
import { getHostPluginConfig,saveHostPluginConfig } from '../../plugin-host/config/access';
import { pluginManagerFields } from './configFields';

const props = defineProps<{item:HostPackage; pluginManager?:boolean}>();
const emit = defineEmits<{close:[];saved:[]}>();
const labels = computed(() => translations.scope(props.item.manifest.id));
const fields = computed(() => {
  const schema = props.item.manifest.configSchema;
  return props.pluginManager ? pluginManagerFields(schema) : schema?.fields ?? {};
});
const snapshot = shallowRef<ConfigSnapshot>();
const draft = ref<ConfigValues>({});
const busy = ref(false);
const error = ref('');
const errorText = computed(() => error.value ? settingsText(error.value) : '');
let disposed = false;
function restoreDefaults() {
  draft.value = { ...draft.value, ...Object.fromEntries(Object.entries(fields.value).map(([key,field]) => [key,field.default])) };
}
async function load() {
  busy.value = true; error.value = '';
  try {
    const result = await getHostPluginConfig(ctx, props.item);
    if (disposed) return;
    snapshot.value = result; draft.value = {...result.value};
  } catch { if (!disposed) error.value = 'plugin.config.load.error'; }
  finally { if (!disposed) busy.value = false; }
}
async function save() {
  if (!snapshot.value || busy.value) return;
  busy.value = true; error.value = '';
  try {
    const result = await saveHostPluginConfig(ctx, props.item,snapshot.value,{...draft.value});
    if (disposed) return;
    snapshot.value = result; draft.value = {...result.value}; emit('saved');
  } catch (reason) {
    if (disposed) return;
    const code = (reason as {code?:unknown})?.code;
    error.value = code === 'CONFLICT' ? 'plugin.config.conflict'
      : code === 'INVALID_ARGUMENT' ? 'plugin.config.invalid' : 'plugin.config.save.error';
  } finally { if (!disposed) busy.value = false; }
}
onMounted(load);
onScopeDispose(() => { disposed = true; });
</script>

<template>
  <form class="plugin-config-panel settings-typography" @submit.prevent="save">
    <p v-if="busy && !snapshot" role="status">{{ settingsText('plugin.config.loading') }}</p>
    <p v-if="error" role="alert">{{ errorText }}</p>
    <p v-if="snapshot && !snapshot.valid" role="status">{{ settingsText('plugin.config.invalid.saved') }}</p>
    <fieldset :disabled="busy || !snapshot">
      <component :is="field.type === 'string' && field.options ? 'div' : 'label'" class="config-field" v-for="(field,key) in fields" :key="key">
        <span>{{ labels.t('settings.' + key + '.title', field.title) }}</span>
        <input v-if="field.type === 'boolean'" v-model="draft[key]" type="checkbox" />
        <SettingsOptionSelect v-else-if="field.type === 'string' && field.options" class="config-select"
          :label="labels.t('settings.' + key + '.title', field.title)" :value="String(draft[key] ?? field.default)"
          :disabled="busy || !snapshot" :options="field.options.map(option => ({ id: option.id,
            name: labels.t('settings.' + key + '.options.' + option.id, option.name), disabled: !option.available }))"
          @change="draft[key] = $event" />
        <input v-else-if="field.type === 'number'" v-model.number="draft[key]" type="number" step="any" :min="field.minimum" :max="field.maximum" required />
        <input v-else v-model="draft[key]" :type="field.type === 'string' && field.secret ? 'password' : 'text'" autocomplete="off" />
      </component>
    </fieldset>
    <footer>
      <button :disabled="busy || !snapshot" type="submit">{{ settingsText('plugin.config.save') }}</button>
      <button :disabled="busy || !snapshot" type="button" @click="restoreDefaults">{{ settingsText('plugin.config.defaults') }}</button>
      <button type="button" @click="emit('close')">{{ settingsText('plugin.config.close') }}</button>
    </footer>
  </form>
</template>

<style scoped>
.plugin-config-panel { padding:16px; }
fieldset { border:0; padding:0; display:grid; gap:12px; }
.config-field { display:flex; align-items:center; justify-content:space-between; gap:16px; }
input:not([type=checkbox]) {
  min-width:160px; padding:6px 8px; border:1px solid var(--smw-border); border-radius:4px;
  background:var(--smw-bg-input); color:var(--smw-text-primary); font:var(--smw-font-control);
}
.config-select { width: 55%; }
input[type=checkbox] { accent-color:var(--smw-button-primary); }
footer { display:flex; gap:8px; margin-top:16px; }
button {
  padding:6px 12px; border:1px solid var(--smw-border); border-radius:6px; font:var(--smw-font-control);
  background:var(--smw-bg-input); color:var(--smw-text-primary);
}
button:enabled:hover { background:var(--smw-bg-selected); }
button[type=submit], button[type=submit]:enabled:hover {
  border-color:var(--smw-button-primary);
  background:var(--smw-button-primary); color:var(--smw-button-primary-text, #fff);
}
button[type=submit]:enabled:hover { filter:brightness(1.08); }
button:focus-visible, input:focus-visible {
  outline:2px solid var(--smw-button-primary); outline-offset:2px;
}
.standalone-config button { font:var(--smw-font-dialog-action); }
button:disabled { opacity:.65; cursor:default; }
p { margin:8px 0; font:var(--smw-font-caption); }
</style>
