<script setup lang="ts">
import type { Track } from '../../../types/music';
import { usePluginContext } from '../../remote-client/vue';
import type {} from '../../folder-cover';
const Cover = usePluginContext()['mono.folder-cover'].component;
defineProps<{ tracks: Track[]; coverUrl?: string | null }>();
</script>
<template><Cover high-resolution class="collection-cover-artwork" :cover-url="coverUrl" :tracks="tracks" tone="night" /></template>
<style scoped>
.collection-cover-artwork { width: 100%; height: 100%; border-radius: 7px; }
</style>
