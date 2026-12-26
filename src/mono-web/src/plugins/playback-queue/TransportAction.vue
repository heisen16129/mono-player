<script setup lang="ts">
import { SkipBack, SkipForward } from '@lucide/vue';
import type { PlaybackQueueService } from '../../../contracts/src/playback-queue';
import type { Track } from '../../types/music';
import { useNotifications } from '../notifications/composables/useNotifications';
import { isPlaybackCancelled, normalizePlaybackErrorMessage } from '../playback/utils/playback';
const props = defineProps<{ service: PlaybackQueueService; action: 'previous' | 'next'; track: Track | null }>();

const { notify } = useNotifications();
let previousAt = -Infinity;
async function run() {
  if (props.action === 'previous') {
    const now = performance.now();
    if (now - previousAt < 120) return;
    previousAt = now;
  }
  try {
    await props.service[props.action]();
  } catch (error) { if (!isPlaybackCancelled(error)) notify(normalizePlaybackErrorMessage(error)); }
}
</script>
<template>
  <button class="icon-button" type="button" :disabled="!track" :aria-label="action === 'previous' ? 'Previous' : 'Next'" @click="run">
    <SkipBack v-if="action === 'previous'" :size="18" fill="currentColor" />
    <SkipForward v-else :size="18" fill="currentColor" />
  </button>
</template>
