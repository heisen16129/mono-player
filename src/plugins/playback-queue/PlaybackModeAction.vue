<script setup lang="ts">
import { Repeat1, Repeat2, Shuffle } from '@lucide/vue';
import { computed } from 'vue';
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { useNotifications } from '../notifications/composables/useNotifications';
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';
import { playbackModeLabel, usePlaybackMode } from '../playback/useMode';

const props = defineProps<{ service: PlaybackQueueService }>();
const { notify } = useNotifications();
const mode = usePlaybackMode(() => props.service.mode);
const label = computed(() => playbackModeLabel(mode.value, readSetting('locale')));

async function toggle() {
  try { await props.service.mode.toggle(); }
  catch (error) { notify(String(error)); }
}
</script>

<template>
  <button class="icon-button" type="button" :aria-label="label" :title="label" @click="toggle">
    <Shuffle v-if="mode === 'shuffle'" :size="18" />
    <Repeat2 v-else-if="mode === 'repeat'" :size="18" />
    <Repeat1 v-else :size="18" />
  </button>
</template>
