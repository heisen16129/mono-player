<script setup lang="ts">
import { usePlayerStore } from '../../stores/player';
import { usePlaybackTrack } from '../playback/useTrack';
import { useDesktopLyricsSync } from './usePlaybackSync';
const player = usePlayerStore();
const { currentPlaybackTrack } = usePlaybackTrack();
useDesktopLyricsSync(() => player.getPlaybackService(), currentPlaybackTrack);
</script>
<template></template>
