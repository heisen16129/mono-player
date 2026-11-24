<script setup lang="ts">
import SourceSearchDialog from './components/SourceSearchDialog.vue';
import type { SourceSearchUIService } from './types';
defineOptions({ inheritAttrs: false });
defineProps<{ searchUI: SourceSearchUIService }>();
</script>

<template>
  <Teleport to="body">
    <SourceSearchDialog
      v-for="dialog in searchUI.dialogs.value"
      :key="dialog.id"
      :label="dialog.options.label"
      :provider-label="dialog.options.providerLabel"
      :searching-text="dialog.options.searchingText"
      :z-index="dialog.options.zIndex"
      :query="dialog.options.query"
      :provider-id="dialog.options.providerId"
      :providers="dialog.options.providers"
      :tab-items="dialog.options.tabItems"
      :results="dialog.options.results"
      :status="dialog.options.status"
      :is-searching="dialog.options.isSearching"
      :is-loading-more="dialog.options.isLoadingMore"
      :resolving-track-key="dialog.options.resolvingTrackKey"
      :track-key="dialog.options.trackKey"
      @apply="dialog.options.apply"
      @close="searchUI.dismiss(dialog.id)"
      @scroll="dialog.options.scroll"
      @search="dialog.options.search"
      @select-provider="dialog.options.selectProvider"
      @update:query="dialog.options.updateQuery"
    />
  </Teleport>
</template>
