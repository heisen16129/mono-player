<script setup lang="ts">
import { ref } from 'vue';
import type { ArtistTrackListProps } from '../types/artists';
import type {} from '../../track-table';
import { usePluginContext } from '../../remote-client/vue';
const TrackTable = usePluginContext()['mono.track-table'].component;

defineProps<ArtistTrackListProps>();

const trackTableRef = ref<InstanceType<typeof TrackTable> | null>(null);
async function playAll() { await trackTableRef.value?.playAll?.(); }
async function locateCurrentTrack() { await trackTableRef.value?.locateCurrentTrack?.(); }
function getActionState() { return trackTableRef.value?.getActionState?.() ?? { canPlayAll: false, canLocateCurrentTrack: false }; }
defineExpose({ getActionState, playAll, locateCurrentTrack });
</script>

<template>
  <div class="artist-track-scroll">
    <TrackTable
      v-if="tracks"
      ref="trackTableRef"
      class="artist-track-table"
      :label="label"
      :tracks="tracks"
      :queue-origin="queueOrigin"
      :active-track="activeTrack"
      :favorite-track-ids="favoriteTrackIds"
      :is-playing="isPlaying"
      wide
      scrollable
      enable-context-menu
    />
  </div>
</template>

<style scoped>
.artist-track-scroll {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  padding-top: 0;
}
</style>
