<script setup lang="ts">
import { Search } from '@lucide/vue';
import { usePluginService } from '../remote-client/useService';
import { usePlaybackTrack } from '../playback/useTrack';
import type {} from './index';
const service = usePluginService('mono.lyrics-search');
const {activeTrack} = usePlaybackTrack();
import { uiText } from '../ui-language/uiText';
defineProps<{ scene?: string }>();
function openSearch() { service.value?.search.open(); }
</script>
<template>
  <button v-if="scene === 'lyrics'" class="lyrics-search-action" type="button" :title="uiText('搜索歌词')" :aria-label="uiText('搜索歌词')" :disabled="!service || !activeTrack" @click="openSearch">
    <Search :size="16" />
  </button>
</template>
<style scoped>
.lyrics-search-action { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; color: inherit; background: transparent; cursor: pointer; }
.lyrics-search-action:hover { background: var(--smw-bg-hover); }
.lyrics-search-action:disabled { opacity: .5; cursor: default; }
</style>
