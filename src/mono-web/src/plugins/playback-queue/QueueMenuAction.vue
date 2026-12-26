<script setup lang="ts">
import { computed } from 'vue';
import { isRemoteTrack } from '../playback/utils/playback';
import { ListPlus, PlayCircle } from '@lucide/vue';
import { uiText } from '../ui-language/uiText';
import type { Track } from '../../types/music';
import { usePlayerStore } from '../../stores/player';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../track-context-menu';
import { reportQueueError } from './platform';
const props = defineProps<{ track: Track; position: 'next' | 'last' }>();
const isOnlineTrack = computed(() => Boolean(props.track.sourceName) || isRemoteTrack(props.track));
const player = usePlayerStore();
const ctx = usePluginContext();
async function queue() {
  const menu = ctx.get('mono.track-context-menu');
  const snapshot = menu?.getSnapshot();
  try {
    const playback = player.requirePlayback();
    if (props.position === 'next') await playback.insertNext(props.track);
    else await playback.append(props.track);
  } catch (error) { reportQueueError(error); }
  finally { if (menu?.getSnapshot() === snapshot) menu?.close(); }
}
</script>
<template>
  <button v-if="position === 'next' || !isOnlineTrack" type="button" role="menuitem" :disabled="!track.path" @click="queue">
    <PlayCircle v-if="position === 'next'" :size="16" /><ListPlus v-else :size="16" />
    {{ position === 'next' ? uiText('下一首播放') : uiText('添加到播放队列') }}
  </button>
</template>
