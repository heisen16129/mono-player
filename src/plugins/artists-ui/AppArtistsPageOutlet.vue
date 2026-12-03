<script setup lang="ts">
import { computed } from 'vue';
import ArtistsView from './ArtistsView.vue';
import { usePlayerStore } from '../../stores/player';
import { useNavigationState } from '../navigation/useState';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
const player = usePlayerStore();
const { activeArtistName } = useNavigationState();
const { activeTrack } = usePlaybackTrack();
const { isAudioPlaying } = usePlaybackClock();
const view = computed(() => ({ activeArtistName: activeArtistName.value, activeTrack: activeTrack.value,
  artistGroups: player.libraryStatistics.artists, favoriteTrackIds: player.favoriteTrackIds,
  isPlaying: isAudioPlaying.value, modelValue: player.query,
}));
</script>
<template><ArtistsView v-bind="view" /></template>
