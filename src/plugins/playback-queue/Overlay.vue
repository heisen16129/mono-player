<script setup lang="ts">
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';
import type { QueueElements } from './elements';
import PlaybackQueuePanel from './components/PlaybackQueuePanel.vue';
import { useQueueView } from './useView';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ service: PlaybackQueueService; elements: QueueElements }>();
const state = useQueueView(() => props.service);
</script>
<template>
  <Teleport to=".mono-window">
    <PlaybackQueuePanel v-if="state.isOpen && state.context" v-bind="state.context"
      @locate="service.locate()" @play-track="service.play($event)" @set-control="elements.setControl($event)"
      @set-track-ref="(id, element) => elements.setTrack(id, element)" />
  </Teleport>
</template>
