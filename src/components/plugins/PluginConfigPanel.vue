<script setup lang="ts">
import { usePluginContext } from '../../plugins/remote-client/vue';
const ctx = usePluginContext();
import { settingsText } from '../../plugins/ui-language/settingsText';
import { translations } from '../../plugins/ui-language/translations';
import { computed,onMounted,onScopeDispose,ref,shallowRef } from 'vue';
import type { ConfigSnapshot,ConfigValues } from '../../../packages/plugin-contracts/src/config';
import type { HostPackage } from '../../plugin-host/package-management/packages';
import { getHostPluginConfig,saveHostPluginConfig } from '../../plugin-host/config/access';

const props = defineProps<{item:HostPackage}>();
const emit = defineEmits<{close:[];saved:[]}>();
const labels = computed(() => translations.scope(props.item.manifest.id));
const fields = computed(() => props.item.manifest.configSchema?.fields ?? {});
const snapshot = shallowRef<ConfigSnapshot>();
const draft = ref<ConfigValues>({});
const busy = ref(false);
const error = ref('');
const errorText = computed(() => error.value ? settingsText(error.value) : '');
let disposed = false;
function restoreDefaults() {
  draft.value = Object.fromEntries(Object.entries(fields.value).map(([key,field]) => [key,field.default]));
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
      <label v-for="(field,key) in fields" :key="key">
        <span>{{ labels.t('settings.' + key + '.title', field.title) }}</span>
        <input v-if="field.type === 'boolean'" v-model="draft[key]" type="checkbox" />
        <select v-else-if="field.type === 'string' && field.options" v-model="draft[key]">
          <option v-for="option in field.options" :key="option.id" :value="option.id" :disabled="!option.available">{{ labels.t('settings.' + key + '.options.' + option.id, option.name) }}</option>
        </select>
        <input v-else-if="field.type === 'number'" v-model.number="draft[key]" type="number" step="any" :min="field.minimum" :max="field.maximum" required />
        <input v-else v-model="draft[key]" :type="field.type === 'string' && field.secret ? 'password' : 'text'" autocomplete="off" />
      </label>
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
label { display:flex; align-items:center; justify-content:space-between; gap:16px; }
input:not([type=checkbox]),select { min-width:160px; padding:6px 8px; border:1px solid var(--border-color,#8884); border-radius:4px; }
footer { display:flex; gap:8px; margin-top:16px; }
button { padding:6px 12px; border:1px solid var(--border-color,#8884); border-radius:6px; font:var(--smw-font-control); }
.standalone-config button { font:var(--smw-font-dialog-action); }
button:disabled { opacity:.45; }
p { margin:8px 0; font:var(--smw-font-caption); }
</style>
