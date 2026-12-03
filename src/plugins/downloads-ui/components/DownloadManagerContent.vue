<script setup lang="ts">
import DownloadEmptyState from './DownloadEmptyState.vue';
import DownloadTrackTable from './DownloadTrackTable.vue';
import type { DownloadManagerContentProps } from '../types/downloadManager';

defineProps<DownloadManagerContentProps>();

</script>

<template>
  <div class="download-manager-content">
    <DownloadTrackTable
      v-if="tracks.length > 0"
      :active-track="activeTrack"
      :download-item-for-track="downloadItemForTrack"
      :favorite-track-ids="favoriteTrackIds"
      :is-playing="isPlaying"
      :row-class="rowClass"
      :show-favorite-action="showFavoriteAction"
      :tracks="tracks"
    />

    <DownloadEmptyState v-else :message="emptyMessage" />
  </div>
</template>

<style scoped>
.download-manager-content {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
</style>
