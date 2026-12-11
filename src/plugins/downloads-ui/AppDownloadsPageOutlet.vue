<script setup lang="ts">
import { computed, provide } from 'vue';
import { cachedThumbnail } from '../track-cover/composables/useTrackCoverThumbUrl';
import { downloadCoverLookup } from './utils/downloadedTrack';
import { usePlayerStore } from '../../stores/player';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import { useDownloadPageAvailability } from './useAvailability';
import DownloadManagerView from './DownloadManagerView.vue';
const player = usePlayerStore();
const covers = computed(() => downloadCoverLookup(player.tracks));
provide(cachedThumbnail, track => track.path ? covers.value(track.path) : undefined);
const { activeTrack } = usePlaybackTrack();
const { isAudioPlaying } = usePlaybackClock();
useDownloadPageAvailability();
const view = computed(() => ({activeTrack:activeTrack.value,favoriteTrackIds:player.favoriteTrackIds,isPlaying:isAudioPlaying.value}));
</script>
<template><DownloadManagerView v-bind="view" /></template>
