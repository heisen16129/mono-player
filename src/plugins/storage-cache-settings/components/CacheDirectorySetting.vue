<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue';
import { settingsText } from '../../ui-language/settingsText';
import { useFileSelection } from '../../storage-files/vue';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { getErrorMessage } from '../../../utils/error';
import { displayPath } from '../../../utils/path';
import type { CacheRemote } from '../composables/useAudioCacheSettings';

interface CacheDirectory {
  path: string;
  defaultPath: string;
  configuredPath: string;
  systemTempPath: string;
  restartRequired: boolean;
}
const props = defineProps<{ remote: CacheRemote }>();
const { selectFolders } = useFileSelection();
const { notify } = useNotifications();
const location = ref<CacheDirectory>();
const busy = ref(false);
let active = true;
onScopeDispose(() => { active = false; });
onMounted(async () => {
  try {
    const snapshot = await props.remote.getCacheDirectory<CacheDirectory>({});
    if (active) location.value = snapshot;
  } catch (error) { if (active) notify(getErrorMessage(error), 'error'); }
});
async function save(path: string | null) {
  const snapshot = await props.remote.setCacheDirectory<CacheDirectory>({ path });
  if (!active) return;
  location.value = snapshot;
  notify(settingsText(snapshot.restartRequired ? 'cache.location.saved.restart' : 'cache.location.saved'), 'success');
}
async function choose() {
  if (busy.value) return;
  busy.value = true;
  try {
    const folder = (await selectFolders({ multiple: false, title: settingsText('choose.cache.directory') }))?.[0];
    if (typeof folder === 'string') await save(folder);
  } catch (error) { if (active) notify(getErrorMessage(error), 'error'); }
  finally { busy.value = false; }
}
async function restore() {
  if (busy.value) return;
  busy.value = true;
  try { await save(null); }
  catch (error) { if (active) notify(getErrorMessage(error), 'error'); }
  finally { busy.value = false; }
}
</script>

<template>
  <div class="field-row wide-field">
    <span class="field-title">{{ settingsText('cache.location') }}</span>
    <div class="path-field">
      <input type="text" readonly :value="displayPath(location?.configuredPath ?? '')" :title="displayPath(location?.configuredPath ?? '')" :placeholder="settingsText('cache.location.loading')" />
      <button class="secondary-button compact" type="button" :disabled="busy || !location" @click="choose">{{ settingsText('choose') }}</button>
      <button class="secondary-button compact" type="button" :disabled="busy || !location || location.configuredPath === location.defaultPath" @click="restore">{{ settingsText('cache.location.restore') }}</button>
    </div>
    <small v-if="location?.restartRequired" class="location-hint" role="status">{{ settingsText('cache.location.restart') }} {{ displayPath(location.path) }}</small>
  </div>
</template>

<style scoped>
.field-row { display:grid; gap:8px; max-width:560px; min-width:0; }
.field-title { color:var(--smw-text-body); font:var(--smw-font-section-title); }
.path-field { display:grid; grid-template-columns:minmax(0,1fr) max-content max-content; gap:8px; align-items:center; }
.path-field input { height:36px; min-width:0; padding:0 12px; border:1px solid var(--smw-border); border-radius:8px; color:var(--smw-text-body); background:var(--smw-bg-input); font:inherit; outline:none; text-overflow:ellipsis; }
.location-hint { overflow-wrap:anywhere; color:var(--smw-text-secondary); font:var(--smw-font-caption); }
@media (max-width:420px) { .path-field { grid-template-columns:minmax(0,1fr) max-content; } .path-field button:last-child { grid-column:2; } }
</style>
