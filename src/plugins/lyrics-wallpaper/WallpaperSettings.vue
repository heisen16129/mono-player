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
  <details class="general-card" open>
    <summary>{{ settingsText('wallpaper.mode') }}</summary>
    <div class="general-card-body">
      <div v-if="status?.supported" class="general-switches">
        <button type="button" class="general-switch" role="switch" :aria-label="settingsText('wallpaper.mode')"
          :aria-checked="status.active" :disabled="busy" @click="select(!status.active)">
          {{ settingsText(status.active ? 'toggle.on' : 'toggle.off') }} <span class="general-dot" aria-hidden="true"></span>
        </button>
      </div>
      <p v-else-if="status">{{ settingsText('wallpaper.windows') }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
  </details>
</template>

<style scoped>
p { margin: 0; color: var(--smw-text-secondary); }
</style>
