<script setup lang="ts">
import { useBaseDialog } from '../../base-dialog/vue';
const BaseDialog = useBaseDialog();
import type { SegmentTabItem } from './SegmentTabs.vue';
import type { PluginSearchTrack } from '../../../types/plugin';
import SourceProviderTabs from './SourceProviderTabs.vue';
import SourceSearchInput from './SourceSearchInput.vue';
import SourceSearchResultsList from './SourceSearchResultsList.vue';

defineProps<{
  label: string;
  providerLabel: string;
  searchingText?: string;
  zIndex?: number;
  isLoadingMore: boolean;
  isSearching: boolean;
  providerId: string | null;
  providers: unknown[];
  query: string;
  resolvingTrackKey: string | null;
  results: PluginSearchTrack[];
  status: string;
  tabItems: SegmentTabItem[];
  trackKey: (track: PluginSearchTrack) => string;
}>();

const emit = defineEmits<{
  apply: [track: PluginSearchTrack];
  close: [];
  scroll: [event: Event];
  search: [];
  selectProvider: [id: string | null];
  'update:query': [value: string];
}>();
</script>

<template>
  <BaseDialog
    :label="label"
    close-label="关闭"
    close-on-overlay
    grid-template-rows="auto auto minmax(0, 1fr)"
    header-padding="10px 12px"
    max-height="min(520px, calc(100vh - 80px))"
    overflow="hidden"
    panel-class="lyrics-search-dialog"
    width="min(660px, calc(100vw - 32px))"
    :z-index="zIndex || 240"
    @close="emit('close')"
  >
    <template #header>
      <SourceSearchInput
        :model-value="query"
        :placeholder="label"
        @update:model-value="emit('update:query', $event)"
        @submit="emit('search')"
      />
    </template>

    <SourceProviderTabs
      v-if="providers.length > 0"
      :label="providerLabel"
      :items="tabItems"
      :model-value="providerId"
      @select="emit('selectProvider', $event)"
    />

    <SourceSearchResultsList
      :searching-text="searchingText"
      :is-loading-more="isLoadingMore"
      :is-searching="isSearching"
      :resolving-track-key="resolvingTrackKey"
      :results="results"
      :status="status"
      :track-key="trackKey"
      @apply="emit('apply', $event)"
      @scroll="emit('scroll', $event)"
    />
  </BaseDialog>
</template>
