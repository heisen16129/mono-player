<script setup lang="ts">
import { Repeat1, Repeat2, Shuffle, SkipBack, SkipForward } from '@lucide/vue';
import type { PlaybackService } from './types';
import { computed } from 'vue';
import { usePlaybackMode, playbackModeLabel } from './useMode';
import type { Track } from '../../types/music';
import { usePlayerStore } from '../../stores/player';
import { useNotifications } from '../notifications/composables/useNotifications';
const props = defineProps<{ playback: PlaybackService; action: 'previous' | 'next' | 'mode'; track: Track | null }>();
const player = usePlayerStore();
const { notify } = useNotifications();
const mode = usePlaybackMode(() => props.playback.mode);
const modeLabel = computed(() => playbackModeLabel(mode.value, player.settings.locale));
let previousAt = -Infinity;
async function run() {
  if (props.action === 'previous') {
    const now = performance.now();
    if (now - previousAt < 120) return;
    previousAt = now;
  }
  try {
    if (props.action === 'mode') {
      await props.playback.mode.toggle();
    } else if (props.action === 'previous') await props.playback.previous();
    else await props.playback.next();
  } catch (error) { notify(String(error)); }
}
</script>
<template>
  <button class="icon-button" type="button" :disabled="action !== 'mode' && !track" :aria-label="action === 'mode' ? modeLabel : action === 'previous' ? 'Previous' : 'Next'" :title="action === 'mode' ? modeLabel : undefined" @click="run">
    <SkipBack v-if="action === 'previous'" :size="18" fill="currentColor" />
    <SkipForward v-else-if="action === 'next'" :size="18" fill="currentColor" />
    <Shuffle v-else-if="mode === 'shuffle'" :size="18" />
    <Repeat2 v-else-if="mode === 'repeat'" :size="18" />
    <Repeat1 v-else :size="18" />
  </button>
</template>
