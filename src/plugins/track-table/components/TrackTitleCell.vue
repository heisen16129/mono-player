<script setup lang="ts">
import type { Track } from '../../../types/music';
import { SlotOutlet } from '../../ui-slots/renderer';

defineProps<{
  active: boolean;
  loading: boolean;
  playing: boolean;
  showCover: boolean;
  track: Track;
}>();
</script>

<template>
  <span class="track-title">
    <SlotOutlet v-if="showCover" name="track-table.row.cover" :slot-props="{ track, active, loading, playing }" />
    <span class="track-title-text" :title="track.title">{{ track.title }}</span>
  </span>
</template>

<style scoped>
.track-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-title-text {
  font: var(--smw-font-track-title);
  display: inline-block;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
