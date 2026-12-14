<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import { computed, ref } from 'vue';
import type { PanelSnapshot } from '../ui-settings/panelSnapshot';
export interface WallpaperStatus { supported: boolean; active: boolean }
import { usePluginContext } from '../remote-client/vue';

const ctx = usePluginContext();
const navigation = ctx['mono.navigation'];
const gateway = ctx.get('mono.remote-client') as GatewayService;

const props = defineProps<{ snapshot: PanelSnapshot<WallpaperStatus> }>();
const status = props.snapshot.value;
const busy = ref(false);
const actionError = ref('');
const error = computed(() => actionError.value || props.snapshot.error.value);
async function select(enabled: boolean) {
  if (!status.value || busy.value || status.value.active === enabled) return;
  busy.value = true;
  actionError.value = '';
  try {
    await props.snapshot.write(async () => {
      const next = await gateway.call<WallpaperStatus>('mono.wallpaper-host-service', 'wallpaper', { enabled });
      if (enabled && next.active) navigation.update({ isSettingsOpen: false });
      return next;
    });
  } catch (failure) {
    actionError.value = failure instanceof Error ? failure.message : String(failure);
  } finally { busy.value = false; }
}
</script>

<template>
  <details class="wallpaper-settings" open>
    <summary>{{ settingsText('wallpaper.mode') }}</summary>
    <div class="wallpaper-body">
    <div v-if="status?.supported" class="wallpaper-options" role="group" :aria-label="settingsText('wallpaper.mode')">
      <button type="button" :aria-pressed="status.active" :disabled="busy" @click="select(true)">{{ settingsText('toggle.on') }}</button>
      <button type="button" :aria-pressed="!status.active" :disabled="busy" @click="select(false)">{{ settingsText('toggle.off') }}</button>
    </div>
    <p v-else-if="status">{{ settingsText('wallpaper.windows') }}</p>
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
