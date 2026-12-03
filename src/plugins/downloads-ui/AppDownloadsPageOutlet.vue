<script setup lang="ts">
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import { useDownloadPageAvailability } from './useAvailability';
import DownloadManagerView from './DownloadManagerView.vue';
const player = usePlayerStore();
const { activeTrack } = usePlaybackTrack();
const { isAudioPlaying } = usePlaybackClock();
useDownloadPageAvailability();
const view = computed(() => ({activeTrack:activeTrack.value,favoriteTrackIds:player.favoriteTrackIds,isPlaying:isAudioPlaying.value}));
</script>
<template><DownloadManagerView v-bind="view" /></template>
