<script setup lang="ts">
import type { TrackRowActionsProps } from '../types/trackTable';
import { SlotOutlet } from '../../ui-slots/renderer';

defineProps<TrackRowActionsProps>();

</script>

<template>
  <span class="track-actions">
    <SlotOutlet name="track-table.row.actions" :slot-props="{
      track, isFavorite, showFavoriteAction, label: toggleFavoriteLabel,
      enableDownloadAction,
    }" />

  </span>
</template>

<style scoped>
.track-actions {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  color: var(--smw-text-secondary);
}

</style>
