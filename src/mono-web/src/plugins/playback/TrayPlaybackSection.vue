<script setup lang="ts">
import { computed, ref } from 'vue';
import { Pause, Play, SkipBack, SkipForward } from '@lucide/vue';
import type { TrayMenuService, TrayState } from '../../../../mono-desktop/client/contracts/tray';
import type { mountTrayPlayback } from './trayRemote';
import ActionButton from '../tray-menu/components/TrayMenuActionButton.vue';
import NowPlayingButton from './components/tray/NowPlayingButton.vue';
import PlaybackModeSubmenu from './components/tray/PlaybackModeSubmenu.vue';
const props = defineProps<{ state: TrayState; tray: TrayMenuService; controls: Awaited<ReturnType<typeof mountTrayPlayback>> }>();
const error = ref('');
const title = computed(() => props.state.title || 'Mono Player');
const artist = computed(() => props.state.artist || 'Mono Player');
async function run(action: 'toggle' | 'previous' | 'next') {
  error.value = '';
  try { await props.controls[action](); await props.tray.action('dismiss'); }
  catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason); }
}
</script>
<template>
  <NowPlayingButton :artist="artist" :title="title" :artwork="state.artwork" @show="tray.action('show')" />
  <div class="tray-menu-section">
    <ActionButton :label="state.isPlaying ? '暂停' : '播放'" @action="run('toggle')">
      <template #icon><Pause v-if="state.isPlaying" :size="15" fill="currentColor" /><Play v-else :size="15" fill="currentColor" /></template>
    </ActionButton>
    <ActionButton label="上一首" @action="run('previous')"><template #icon><SkipBack :size="15" fill="currentColor" /></template></ActionButton>
    <ActionButton label="下一首" @action="run('next')"><template #icon><SkipForward :size="15" fill="currentColor" /></template></ActionButton>
    <PlaybackModeSubmenu :mode="state.playbackMode" :set-mode="controls.setPlaybackMode" @selected="tray.action('dismiss')" />
    <span v-if="error" role="alert">{{ error }}</span>
  </div>
</template>
<style scoped>
.tray-menu-section { display: grid; gap: 2px; padding-top: 7px; border-top: 1px solid var(--smw-border-soft); }
</style>
