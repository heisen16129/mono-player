<script setup lang="ts">
import { Plug, Settings, Speaker, X } from '@lucide/vue';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { TrayMenuService, TrayState } from '../../../../mono-desktop/client/contracts/tray';
const props=defineProps<{service:TrayMenuService}>();
import { usePluginContext } from '../remote-client/vue';
import type { ThemeSnapshot } from '../../../contracts/src/ui-theme';
const ctx = usePluginContext();
import { SlotOutlet } from '../ui-slots/renderer';
import TrayMenuActionButton from './components/TrayMenuActionButton.vue';
import { artistLabel } from '../../utils/artist';


const fallbackState: TrayState = {
  title: 'Mono Player',
  artist: '',
  artwork: null,
  isPlaying: false,
  playbackMode: 'repeat',
  menuItems: [],
};

const state = ref(fallbackState);
let trackRevision = 0;
let statusRevision = 0;
const service=async()=>props.service;

async function runAction(action: string, pluginId?: string, itemCount?: number) {
  await (await service()).action(action, pluginId, itemCount);
}

function dismissOnEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  void runAction('dismiss');
}

async function refreshPlaybackState() {
  const trackAtRequest = trackRevision, statusAtRequest = statusRevision;
  const nextState=await (await service()).state();
  if (disposed) return;
  if (trackAtRequest !== trackRevision) {
    nextState.title = state.value.title;
    nextState.artist = state.value.artist;
    nextState.artwork = state.value.artwork;
  }
  if (statusAtRequest !== statusRevision) nextState.isPlaying = state.value.isPlaying;
  state.value = nextState;
}

async function refreshTrayState() {
  const [, settings] = await Promise.all([
    refreshPlaybackState(),
    ctx.remote['mono.ui-theme-host-service'].listThemes<ThemeSnapshot>({}),
  ]);
  if(disposed)return;
  const theme = String(settings?.activeTheme || 'blueWhite');
  document.documentElement.dataset.theme = theme.startsWith('custom:') ? 'custom' : theme === 'pink' ? 'pink' : 'blueWhite';
}

async function onFocus() {
  try { await refreshTrayState(); if (!disposed) await runAction('layout', undefined, state.value.menuItems.length); }
  catch (error) { if (!disposed) console.warn('Tray refresh failed', error); }
}

let stopState:(()=>Promise<void>)|undefined;
let stopTrack:(()=>Promise<void>)|undefined;
let disposed = false;
onMounted(async () => {
  window.addEventListener('keydown', dismissOnEscape);
  const provider=await service();if(disposed)return;
  const stopAdvanced = await provider.subscribeTrack(event => {
    if (disposed) return;
    trackRevision++;
    state.value = {
      ...state.value,
      title: event.track?.title || fallbackState.title,
      artist: artistLabel(event.track?.artist, ''),
      artwork: event.track?.artwork ?? null,
    };
  });
  if (disposed) { await stopAdvanced(); return; }
  stopTrack = stopAdvanced;
  const stop = await provider.subscribePlaybackStatus(({ status }) => {
    if (disposed) return;
    statusRevision++;
    state.value = { ...state.value, isPlaying: status === 'playing' };
  });
  if(disposed){await stop();return;}stopState=stop;
  await refreshTrayState();
  if (disposed) return;
  window.addEventListener('focus', onFocus);
  await runAction('ready', undefined, state.value.menuItems.length);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', dismissOnEscape);
  disposed = true;
  void stopState?.().catch(()=>{});
  void stopTrack?.().catch(()=>{});
  window.removeEventListener('focus', onFocus);
});
</script>

<template>
  <main class="tray-menu-shell">
    <SlotOutlet name="tray.menu.sections" :slot-props="{ state }" />

    <div class="tray-menu-section">
      <TrayMenuActionButton v-for="item in state.menuItems" :key="item.pluginId + ':' + item.action"
        :label="item.label" @action="runAction(item.action, item.pluginId)">
        <template #icon><Settings v-if="item.icon === 'settings'" :size="15" /><Speaker v-else-if="item.icon === 'speaker'" :size="15" /><Plug v-else :size="15" /></template>
      </TrayMenuActionButton>
      <TrayMenuActionButton label="退出" @action="runAction('exit')">
        <template #icon><X :size="15" /></template>
      </TrayMenuActionButton>
    </div>
  </main>
</template>

<style scoped>
.tray-menu-shell {
  --smw-font-control: 400 13px/1.4 var(--smw-font-sans);
  --smw-font-nav: 600 13px/1.4 var(--smw-font-sans);
  --smw-font-caption: 400 12px/1.4 var(--smw-font-sans);
  display: grid;
  grid-template-rows: auto auto auto;
  gap: 7px;
  width: 100%;
  height: 100%;
  padding: 8px;
  border: 1px solid var(--smw-border);
  border-radius: 10px;
  color: var(--smw-text-body);
  background: var(--smw-bg-workspace, #fbfdff);
  box-shadow: 0 14px 34px rgb(0 0 0 / 18%);
  font-family: var(--smw-font-sans);
  box-sizing: border-box;
}

.tray-menu-section {
  display: grid;
  gap: 2px;
  padding-top: 7px;
  border-top: 1px solid var(--smw-border-soft);
}
</style>
