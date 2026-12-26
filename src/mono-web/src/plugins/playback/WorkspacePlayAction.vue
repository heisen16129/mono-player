<script setup lang="ts">
import type { Track } from '../../types/music';
import type { TrackTableController } from '../track-table/types/trackTable';
import PlayButton from '../workspace-view/components/CollectionHeroPlayButton.vue';
defineProps<{ pageKey?: string; entryKey: string; tracks: Track[]; canPlay: boolean; playLabel: string; controller?: TrackTableController | null }>();
</script>
<template><PlayButton v-if="pageKey === entryKey" :disabled="!canPlay" :label="playLabel" @play="controller?.playAll()" /></template>
