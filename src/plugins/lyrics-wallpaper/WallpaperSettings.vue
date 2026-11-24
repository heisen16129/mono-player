<script setup lang="ts">
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import { onMounted, onScopeDispose, ref } from 'vue';
import { usePluginContext } from '../remote-client/vue';

const ctx = usePluginContext();
const navigation = ctx['mono.navigation'];
const gateway = ctx.get('mono.gateway') as GatewayService;

const status = ref<{ supported: boolean; active: boolean }>();
const busy = ref(false);
const error = ref('');
let active = true;
const listener = gateway.subscribe('mono.desktop-access', 'wallpaperChanged', () => { if (active) void refresh(); });
void listener.then(subscription => { void subscription.done.catch(() => {}); }).catch(failure => { if (active) error.value = String(failure); });

async function refresh(enabled?: boolean) {
  error.value = '';
  try {
    const result = await gateway.call<{ supported: boolean; active: boolean }>('mono.desktop-access', 'wallpaper', enabled === undefined ? {} : { enabled });
    if (!active) return;
    status.value = result;
    if (enabled && status.value?.active) navigation.update({ isSettingsOpen: false });
  } catch (failure) {
    error.value = typeof failure === 'object' && failure && 'message' in failure
      ? String(failure.message) : String(failure);
  }
}

async function toggle() {
  if (!status.value || busy.value) return;
  busy.value = true;
  try { await refresh(!status.value.active); }
  finally { busy.value = false; }
}

onMounted(() => { void refresh(); });
onScopeDispose(() => { active = false; void listener.then(subscription => subscription.close()).catch(() => {}); });
</script>

<template>
  <div class="wallpaper-settings">
    <label v-if="status?.supported">
      <span>壁纸模式</span>
      <input type="checkbox" role="switch" :checked="status.active" :disabled="busy" @click.prevent="toggle">
    </label>
    <p v-else-if="status">歌词壁纸目前仅支持 Windows。</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
@import '../settings-lyrics/components/lyricsSwitch.css';

.wallpaper-settings {
  display: grid;
  gap: 12px;
}

.wallpaper-settings label {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
