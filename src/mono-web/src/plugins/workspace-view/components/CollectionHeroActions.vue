<script setup lang="ts">
import CollectionHeroLocateButton from './CollectionHeroLocateButton.vue';
import { SlotOutlet } from '../../ui-slots/renderer';
import type { Track } from '../../../types/music';
import type { TrackTableController } from '../../track-table/types/trackTable';

defineProps<{
  pageKey?: string;
  controller?: TrackTableController | null;
  tracks: Track[];
  canLocate: boolean;
  canPlay: boolean;
  locateLabel: string;
  playLabel: string;
}>();

const emit = defineEmits<{
  locate: [];
}>();
</script>

<template>
  <div class="collection-hero-actions">
    <slot name="play">
      <SlotOutlet name="workspace.hero.actions" :slot-props="{ pageKey, tracks, canPlay, playLabel, controller }" />
    </slot>
    <CollectionHeroLocateButton :disabled="!canLocate" :label="locateLabel" @locate="emit('locate')" />
  </div>
</template>

<style scoped>
.collection-hero-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 24px;
}

@media (max-height: 760px) and (min-width: 821px) {
  .collection-hero-actions {
    margin-top: 18px;
  }
}

@media (max-height: 660px) and (min-width: 821px) {
  .collection-hero-actions {
    margin-top: 12px;
  }
}
</style>
