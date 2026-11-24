<script setup lang="ts">
import { Plug, Pause, Play, Settings, SkipBack, SkipForward, X } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { TrayMenuService, TrayState } from '../../../packages/plugin-contracts/src/tray';
const props=defineProps<{service:TrayMenuService}>();
import { usePluginContext } from '../remote-client/vue';
import type { ThemeSnapshot } from '../../../packages/plugin-contracts/src/ui-theme';
const ctx = usePluginContext();
import TrayMenuActionButton from './components/TrayMenuActionButton.vue';
import TrayMenuNowPlayingButton from './components/TrayMenuNowPlayingButton.vue';
import TrayMenuPlaybackModeSubmenu from './components/TrayMenuPlaybackModeSubmenu.vue';


const fallbackState: TrayState = {
  title: 'Mono Player',
  artist: '',
  isPlaying: false,
  menuItems: [],
};

const state = ref(fallbackState);
const service=async()=>props.service;

const title = computed(() => state.value.title || 'Mono Player');
const artist = computed(() => state.value.artist || 'Mono Player');
const playLabel = computed(() => (state.value.isPlaying ? '\u6682\u505c' : '\u64ad\u653e'));

async function runAction(action: string, pluginId?: string) {
  await (await service()).action(action, pluginId);
}

async function refreshPlaybackState() {
  const nextState=await (await service()).state();
  if(!disposed)state.value=nextState;
}

async function refreshTrayState() {
  const [nextState, settings] = await Promise.all([
    service().then(value=>value.state()),
    ctx.remote['mono.ui-theme-service'].listThemes<ThemeSnapshot>({}),
  ]);
  if(disposed)return;
  state.value = nextState;
  const theme = String(settings?.activeTheme || 'blueWhite');
  document.documentElement.dataset.theme = theme.startsWith('custom:') ? 'custom' : theme === 'pink' ? 'pink' : 'blueWhite';
}

let stopState:(()=>Promise<void>)|undefined;
let disposed = false;
onMounted(async () => {
  const provider=await service();if(disposed)return;
  const stop=await provider.subscribe(()=>refreshPlaybackState());
  if(disposed){await stop();return;}stopState=stop;
  await refreshTrayState();
  if (disposed) return;
  window.addEventListener('focus', refreshTrayState);
});

onBeforeUnmount(() => {
  disposed = true;
  void stopState?.().catch(()=>{});
  window.removeEventListener('focus', refreshTrayState);
});
</script>

<template>
  <main class="tray-menu-shell">
    <TrayMenuNowPlayingButton :artist="artist" :title="title" @show="runAction('show')" />

    <div class="tray-menu-section">
      <TrayMenuActionButton :label="playLabel" @action="runAction('toggle-play')">
        <template #icon>
          <Play v-if="!state.isPlaying" :size="15" fill="currentColor" />
          <Pause v-else :size="15" fill="currentColor" />
        </template>
      </TrayMenuActionButton>
      <TrayMenuActionButton label="上一首" @action="runAction('previous')">
        <template #icon><SkipBack :size="15" fill="currentColor" /></template>
      </TrayMenuActionButton>
      <TrayMenuActionButton label="下一首" @action="runAction('next')">
        <template #icon><SkipForward :size="15" fill="currentColor" /></template>
      </TrayMenuActionButton>
      <TrayMenuPlaybackModeSubmenu @action="runAction($event)" />
    </div>

    <div class="tray-menu-section">
      <TrayMenuActionButton label="设置" @action="runAction('settings')">
        <template #icon><Settings :size="15" /></template>
      </TrayMenuActionButton>
      <TrayMenuActionButton v-for="item in state.menuItems" :key="item.pluginId + ':' + item.action"
        :label="item.label" @action="runAction(item.action, item.pluginId)">
        <template #icon><Plug :size="15" /></template>
      </TrayMenuActionButton>
      <TrayMenuActionButton label="退出" @action="runAction('exit')">
        <template #icon><X :size="15" /></template>
      </TrayMenuActionButton>
    </div>
  </main>
</template>

<style scoped>
.tray-menu-shell {
  display: grid;
  grid-template-rows: auto auto auto;
  gap: 7px;
  width: 100%;
  height: 100%;
  padding: 8px;
  border: 1px solid var(--smw-border);
  border-radius: 10px;
  color: var(--smw-text-body);
  background: color-mix(in srgb, var(--smw-bg-workspace) 96%, transparent);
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
