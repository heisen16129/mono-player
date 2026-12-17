<script setup lang="ts">
import type { LyricsRendererContext } from '../types/lyricsRenderer';
import { PlaybackControlsOutlet } from '../../playback-bar/controlsOutlet';
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  context: LyricsRendererContext;
  showProgress?: boolean;
  autoHidden?: boolean;
  setHovered?: (hovered: boolean) => void;
}>();
</script>

<template>
  <PlaybackControlsOutlet scene="lyrics" :show-progress="props.showProgress !== false"
    :auto-hidden="autoHidden" :set-hovered="setHovered" />
</template>
