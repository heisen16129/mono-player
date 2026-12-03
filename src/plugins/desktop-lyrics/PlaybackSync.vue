<script setup lang="ts">
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import { usePlaybackLyricsState } from '../lyrics-page-ui/useLyrics';
import { useDesktopLyricsSync } from './usePlaybackSync';
const player = usePlayerStore();
const { activeTrack, isPreparingActiveTrack } = usePlaybackTrack();
const { playbackTime, isAudioPlaying } = usePlaybackClock();
const { playbackLyricVariant } = usePlaybackLyricsState(activeTrack, isPreparingActiveTrack);
useDesktopLyricsSync({ playbackService: () => player.getPlaybackService(), activeTrack, playbackTime, isAudioPlaying,
  playbackLyricVariant, settings: computed(() => player.settings), theme: computed(() => player.theme) });
</script>
<template></template>
