<script setup lang="ts">
import { toRef } from 'vue';
import { usePluginSearchTableTracks } from '../composables/usePluginSearchTableTracks';
import type { Track } from '../../../types/music';
import type { PluginSearchTrack } from '../../../types/plugin';
import type {} from '../../track-table';
import { usePluginContext } from '../../remote-client/vue';
const TrackTable = usePluginContext()['mono.track-table'].component;
import PluginSearchLoadMoreFooter from './PluginSearchLoadMoreFooter.vue';

const props = defineProps<{
  activePlaybackTrack: Track | null;
  activeTrackKey: string | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  loadMoreError: string | null;
  loadingMore: boolean;
  resolvingTrackKey: string | null;
  results: PluginSearchTrack[];
}>();

const emit = defineEmits<{
  retryLoadMore: [];
}>();

const {
  activeTrack,
  getTrackIdentityKey,
  pluginTracks,
  preparingTrackId,
} = usePluginSearchTableTracks({
  activePlaybackTrack: toRef(props, 'activePlaybackTrack'),
  activeTrackKey: toRef(props, 'activeTrackKey'),
  resolvingTrackKey: toRef(props, 'resolvingTrackKey'),
  results: toRef(props, 'results'),
});

</script>

<template>
  <div class="plugin-result-body">
    <TrackTable
      label="Plugin search results"
      :tracks="pluginTracks"
      :active-track="activeTrack"
      :preparing-track-id="preparingTrackId"
      :track-key="getTrackIdentityKey"
      enable-download-action
      :favorite-track-ids="favoriteTrackIds"
      hide-action-header
      :is-playing="isPlaying"
      wide
      enable-context-menu
    />
    <PluginSearchLoadMoreFooter
      :load-more-error="loadMoreError"
      :loading-more="loadingMore"
      @retry="emit('retryLoadMore')"
    />
  </div>
</template>

<style scoped>
.plugin-result-body {
  min-width: 0;
}
</style>
