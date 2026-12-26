<script setup lang="ts">
import type { PluginSearchViewProps } from '../types/discoverMusicPage';
import PluginSearchResultsList from './PluginSearchResultsList.vue';
import PluginSearchToolbar from './PluginSearchToolbar.vue';

defineProps<PluginSearchViewProps>();

const emit = defineEmits<{
  clearSearchHistory: [];
  retry: [];
  backLocal: [];
  loadMore: [];
  retryLoadMore: [];
  removeSearchHistory: [keyword: string];
  search: [keyword: string];
  selectProvider: [providerId: string];
}>();

</script>

<template>
  <section class="plugin-search-view content-page">
    <PluginSearchToolbar
      :active-provider-id="activeProviderId"
      :loading="loading"
      :providers="providers"
      :query="query"
      :search-history="searchHistory"
      @clear-search-history="$emit('clearSearchHistory')"
      @remove-search-history="$emit('removeSearchHistory', $event)"
      @search="emit('search', $event)"
      @select-provider="emit('selectProvider', $event)"
    />

    <PluginSearchResultsList
      :active-playback-track="activePlaybackTrack"
      :active-track-key="activeTrackKey"
      :error="error"
      :favorite-track-ids="favoriteTrackIds"
      :has-more="hasMore"
      :is-playing="isPlaying"
      :load-more-error="loadMoreError"
      :loading="loading"
      :loading-more="loadingMore"
      :resolving-track-key="resolvingTrackKey"
      :results="results"
      @load-more="emit('loadMore')"
      @retry="emit('retry')"
      @retry-load-more="emit('retryLoadMore')"
    />
  </section>
</template>

<style scoped>
.plugin-search-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  overflow: hidden;
  padding-block: 22px 24px;
  background: var(--smw-bg-workspace);
}

</style>
