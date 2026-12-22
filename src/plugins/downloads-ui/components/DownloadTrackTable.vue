<script setup lang="ts">
import DownloadSourceBadge from './DownloadSourceBadge.vue';
import DownloadStatusCell from './DownloadStatusCell.vue';
import type {} from '../../track-table';
import { usePluginContext } from '../../remote-client/vue';
const TrackTable = usePluginContext()['mono.track-table'].component;
import type { DownloadItem, Track } from '../../../types/music';
import { downloadTrackIdentityKey } from '../utils/downloadedTrack';

defineProps<{
  activeTrack: Track | null;
  downloadItemForTrack: (track: Track) => DownloadItem | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  rowClass: (track: Track) => Record<string, boolean>;
  showFavoriteAction: boolean;
  tracks: Track[];
}>();



</script>

<template>
  <TrackTable
    :active-track="activeTrack"
    menu-context="downloads"
    enable-context-menu
    extra-columns="118px 88px"
    :favorite-track-ids="favoriteTrackIds"
    :is-playing="isPlaying"
    highlight-class="is-context-open"
    label="下载管理"
    :row-class="rowClass"
    scrollable
    :show-favorite-action="showFavoriteAction"
    :tracks="tracks"
    :queue-origin="{ type: 'downloads' }"
    :track-key="downloadTrackIdentityKey"
    wide
  >
    <template #extraHead>
      <span>来源</span>
      <span>状态</span>
    </template>
    <template #extraCells="{ track }">
      <span><DownloadSourceBadge :source-name="downloadItemForTrack(track)?.sourceName" /></span>
      <DownloadStatusCell :item="downloadItemForTrack(track)" />
    </template>
  </TrackTable>
</template>
