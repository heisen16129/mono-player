<script setup lang="ts">
import type { LyricsRendererContext } from '../../../types/lyricsRenderer';
import type { PlayerDockController } from '../../../types/playerDockController';
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  context: LyricsRendererContext;
  controller?: PlayerDockController | null;
  showProgress?: boolean;
  autoHidden?: boolean;
  setHovered?: (hovered: boolean) => void;
}>();
</script>

<template>
  <component
    v-if="props.controller?.controlsOutlet"
    :is="props.controller.controlsOutlet"
    name="player.controls"
    :slot-props="{ scene: 'lyrics', controller: props.controller, lyrics: props.context, showProgress: props.showProgress !== false, autoHidden, setHovered }"
  />
</template>
