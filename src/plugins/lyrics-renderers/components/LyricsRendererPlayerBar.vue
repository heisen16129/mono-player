<script setup lang="ts">
import type { LyricsRendererContext } from '../types/lyricsRenderer';
import { usePlaybackControlsView } from '../../playback-bar/useControlsView';
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  context: LyricsRendererContext;
  showProgress?: boolean;
  autoHidden?: boolean;
  setHovered?: (hovered: boolean) => void;
}>();
const controlsView=usePlaybackControlsView();
</script>

<template>
  <component
    v-if="controlsView"
    :is="controlsView"
    name="player.controls"
    :slot-props="{ scene: 'lyrics', showProgress: props.showProgress !== false, autoHidden, setHovered }"
  />
</template>
