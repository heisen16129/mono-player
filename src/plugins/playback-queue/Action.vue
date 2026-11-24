<script setup lang="ts">
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';
import type { QueueElements } from './elements';
import PlaybackQueuePopover from './components/PlaybackQueuePopover.vue';
import { useQueueView } from './useView';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ service: PlaybackQueueService; elements: QueueElements }>();
const state = useQueueView(() => props.service);
</script>
<template>
  <PlaybackQueuePopover v-if="state.context" :is-open="state.isOpen" :locale="state.context.locale"
    @toggle="service.toggle()" @set-control="elements.setControl($event)" />
</template>
