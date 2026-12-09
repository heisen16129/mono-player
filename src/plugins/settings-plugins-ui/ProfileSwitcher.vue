<script setup lang="ts">
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { settingsText } from '../ui-language/settingsText';
import { computed, ref, watch } from 'vue';
import { selectBuiltinProfile } from '../../plugin-host/boot/profileAccess';
import type { ProfileSelection } from '../../plugin-host/boot/profile';
import type { PanelSnapshot } from '../ui-settings/panelSnapshot';

const props = defineProps<{ english: boolean; snapshot: PanelSnapshot<ProfileSelection> }>();
const { value: status, loading, error: readError } = props.snapshot;
const chosen = ref('');
const saving = ref(false);
const writeError = ref('');
const busy = computed(() => loading.value || saving.value);
function message(failure: unknown): string {
  const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : '';
  if (code === 'CONFLICT') return settingsText('that.profile.already.exists');
  return settingsText('unable.to.update.profiles.the.running.profile.is.unchanged');
}
const error = computed(() => writeError.value || (readError.value ? message(readError.value) : ''));
watch(() => status.value?.selected, next => { if (next !== undefined) chosen.value = next; }, { immediate: true });
function load() { writeError.value = ''; props.snapshot.invalidate(); }
async function apply() {
  if (busy.value || !chosen.value) return;
  saving.value = true;
  writeError.value = '';
  const next = chosen.value;
  try { await props.snapshot.write(() => selectBuiltinProfile(ctx, next)); }
  catch (failure) { writeError.value = message(failure); }
  finally { saving.value = false; }
}
</script>

<template>
  <details class="profile-switcher" open>
    <summary>{{ settingsText('plugin.profiles') }}</summary>
    <div class="profile-body">
      <template v-if="status">
        <p>{{ settingsText('running') }}：<strong>{{ status.current }}</strong></p>
        <label>{{ settingsText('next.launch') }}
          <select v-model="chosen" :disabled="busy" :aria-label="settingsText('plugin.profile')">
            <option v-for="item in status.names" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <button type="button" :disabled="busy || chosen === status.selected" @click="apply">{{ settingsText('use.next.launch') }}</button>
        <p v-if="status.current !== status.selected" role="status">{{ settingsText('restart.the.app.to.use') }} {{ status.selected }}</p>
      </template>
      <small v-else-if="busy || !error" role="status">{{ settingsText('loading.profiles') }}</small>
      <p v-if="error" role="alert">{{ error }}</p>
      <button v-if="!status && !busy && error" type="button" @click="load">{{ settingsText('retry') }}</button>
    </div>
  </details>
</template>

<style scoped>
.profile-switcher { min-width: 0; border: 1px solid var(--smw-border); border-radius: 8px; }
.profile-body { display: grid; gap: 10px; padding: 12px; }
p { margin: 0; font: var(--smw-font-body); overflow-wrap: anywhere; }
strong { font-weight: var(--smw-font-weight-semibold); }
label { display: flex; align-items: center; justify-content: space-between; gap: 12px; font: var(--smw-font-body); }
select, input { box-sizing: border-box; min-width: 0; width: 65%; padding: 7px 10px; border: 1px solid var(--smw-border); border-radius: 6px; background: var(--smw-bg-input); color: var(--smw-text-body); font: var(--smw-font-control); }
button { padding: 7px 10px; border: 1px solid var(--smw-border); border-radius: 6px; background: var(--smw-bg-input); color: var(--smw-text-body); font: var(--smw-font-control); cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
small { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
</style>
