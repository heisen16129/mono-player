<script setup lang="ts">
import { Maximize, Minimize } from '@lucide/vue';
import { useLyricsPageActions } from './useActions';
import { usePluginService } from '../remote-client/useService';
import { useLyricsViewVisibility } from './composables/useLyricsViewVisibility';
import { windowPlatform } from '../../platform/window';
const { service, isFullscreen, toggleLyricsFullscreen } = useLyricsPageActions();
const { isLyricsOpen } = useLyricsViewVisibility(usePluginService('mono.lyrics-page-ui.presentation'));
async function toggle() {
  try { await toggleLyricsFullscreen(); }
  catch (error) { console.warn('Fullscreen change failed', error); }
}
</script>

<template>
  <button v-if="isLyricsOpen && windowPlatform.capabilities.fullscreen" class="window-control" type="button"
    :disabled="!service" :aria-label="isFullscreen ? '退出全屏' : '切换全屏'" :title="isFullscreen ? '退出全屏' : '切换全屏'" @click.stop="toggle">
    <Minimize v-if="isFullscreen" :size="15" />
    <Maximize v-else :size="15" />
  </button>
</template>
