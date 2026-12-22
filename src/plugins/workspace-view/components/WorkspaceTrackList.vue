<script setup lang="ts">
import { ref } from 'vue';
import type { WorkspaceTrackListProps } from '../types/workspace';
import type {} from '../../track-table';
import { usePluginContext } from '../../remote-client/vue';
const TrackTable = usePluginContext()['mono.track-table'].component;
import WorkspaceEmptyState from './WorkspaceEmptyState.vue';

defineProps<WorkspaceTrackListProps>();


const trackTableRef = ref<InstanceType<typeof TrackTable> | null>(null);

async function playAll() { await trackTableRef.value?.playAll?.(); }
async function locateCurrentTrack() { await trackTableRef.value?.locateCurrentTrack?.(); }
function getActionState() { return trackTableRef.value?.getActionState?.() ?? { canPlayAll: false, canLocateCurrentTrack: false }; }

defineExpose({
  getActionState,
  playAll,
  locateCurrentTrack,
});
</script>

<template>
  <div class="track-scroll-area">
    <p v-if="error" class="error">{{ error }}</p>
    <WorkspaceEmptyState v-if="tracks.length === 0" :message="emptyMessage" />

    <TrackTable
      v-else
      ref="trackTableRef"
      label="Songs"
      :tracks="tracks"
      :queue-origin="queueOrigin"
      :active-track="activeTrack"
      :favorite-track-ids="favoriteTrackIds"
      :preparing-track-id="preparingTrackId"
      :is-playing="isPlaying"
      :wide="isWideCollection"
      scrollable
      enable-context-menu
    />
  </div>
</template>

<style scoped>
.error {
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid var(--smw-error-border);
  border-radius: 8px;
  color: var(--smw-error-text);
  background: var(--smw-error-bg);
  font: var(--smw-font-body);
}

.track-scroll-area {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  padding-top: 0;
}
</style>
