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
const listener = gateway.subscribe('mono.wallpaper-access', 'wallpaperChanged', () => { if (active) void refresh(); });
void listener.then(subscription => { void subscription.done.catch(() => {}); }).catch(failure => { if (active) error.value = String(failure); });

async function refresh(enabled?: boolean) {
  error.value = '';
  try {
    const result = await gateway.call<{ supported: boolean; active: boolean }>('mono.wallpaper-access', 'wallpaper', enabled === undefined ? {} : { enabled });
    if (!active) return;
    status.value = result;
    if (enabled && status.value?.active) navigation.update({ isSettingsOpen: false });
  } catch (failure) {
    error.value = typeof failure === 'object' && failure && 'message' in failure
      ? String(failure.message) : String(failure);
  }
}

async function select(enabled: boolean) {
  if (!status.value || busy.value || status.value.active === enabled) return;
  busy.value = true;
  try { await refresh(enabled); }
  finally { busy.value = false; }
}

onMounted(() => { void refresh(); });
onScopeDispose(() => { active = false; void listener.then(subscription => subscription.close()).catch(() => {}); });
</script>

<template>
  <details class="wallpaper-settings" open>
    <summary>壁纸模式</summary>
    <div class="wallpaper-body">
    <div v-if="status?.supported" class="wallpaper-options" role="group" aria-label="壁纸模式">
      <button type="button" :aria-pressed="status.active" :disabled="busy" @click="select(true)">开启</button>
      <button type="button" :aria-pressed="!status.active" :disabled="busy" @click="select(false)">关闭</button>
    </div>
    <p v-else-if="status">歌词壁纸目前仅支持 Windows。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    </div>
  </details>
</template>

<style scoped>
.wallpaper-settings {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-panel);
}

summary {
  position: relative;
  padding-right: 20px;
  list-style: none;
  color: var(--smw-text-primary);
  font: var(--smw-font-section-title);
  cursor: pointer;
}

summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.wallpaper-settings[open] > summary::after { content: '▾'; }

.wallpaper-body {
  display: grid;
  gap: 12px;
  margin-top: 14px;
}

.wallpaper-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.wallpaper-options button { min-height: 36px; padding: 8px 12px; border: 1px solid var(--smw-border); background: transparent; color: var(--smw-text-body); font: var(--smw-font-control);  cursor: pointer; }
.wallpaper-options button:first-child { border-radius: 8px 0 0 8px; }
.wallpaper-options button:last-child { margin-left: -1px; border-radius: 0 8px 8px 0; }
.wallpaper-options button[aria-pressed="true"] { position: relative; border-color: var(--smw-button-primary); color: var(--smw-text-primary); font-weight: var(--smw-font-weight-semibold); background: var(--smw-bg-selected); }
.wallpaper-options button:disabled { cursor: wait; }
</style>
