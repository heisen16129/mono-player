<script setup lang="ts">
import { computed, toRef } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { useLocalTrackMenu } from '../track-context-menu/useLocalTrack';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../track-context-menu';
const ctx = usePluginContext();
import { uiText } from '../ui-language/uiText';
import { ImagePlus } from '@lucide/vue';
import { isRemoteTrack } from '../playback/utils/playback';
import type { Track } from '../../types/music';
const props = defineProps<{ track: Track; openCover: (track: Track) => Promise<void> }>();
const player = usePlayerStore();
const localTrackMenu = useLocalTrackMenu(toRef(props, 'track'));
const canChangeCover = computed(() => localTrackMenu.value && player.settings.enableTrackCoverEdit);
function open() {
  if (!canChangeCover.value || isRemoteTrack(props.track)) return;
  void props.openCover(props.track);
  ctx.get('mono.track-context-menu')?.close();
}
</script>
<template>
  <button type="button" role="menuitem" v-if="canChangeCover" :disabled="!track.path" @click="open">
    <ImagePlus :size="16" />{{ uiText('更换封面') }}
  </button>
</template>
