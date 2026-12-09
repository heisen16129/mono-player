<script setup lang="ts">
import type { Track } from '../../../../types/music';
import { usePlayerStore } from '../../../../stores/player';
import { usePluginContext } from '../../../remote-client/vue';
import type {} from '../../../folder-cover';
import type {} from '../../cover-crop';
const ctx = usePluginContext();
const Cover = ctx['mono.folder-cover'].component;
const player = usePlayerStore();
const props = defineProps<{ playlistId: string | null; tracks: Track[]; coverUrl?: string | null }>();
function edit() {
  if (!props.playlistId) return;
  const playlist = player.playlists.find(item => item.id === props.playlistId);
  ctx['mono.playlist.cover-crop.dialog.state'].openCrop?.(playlist?.cover ?? '', props.playlistId);
}
</script>
<template><Cover high-resolution class="collection-cover-artwork" :cover-url="coverUrl" :tracks="tracks" tone="night" @contextmenu.prevent="edit" /></template>
<style scoped>
.collection-cover-artwork { width: 100%; height: 100%; border-radius: 7px; }
</style>
