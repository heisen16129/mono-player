<script setup lang="ts">
import { onMounted, onScopeDispose, watch } from 'vue';
import { useSourceSearch } from '../source-search-ui/useSourceSearch';
import type { SourceSearchUIService, SourceSearchDialogHandle } from '../source-search-ui/types';
import { artworkUrlDataUrl } from '../../platform/images';
import { createArtworkResources } from '../track-cover/services/artworkResources';
import type { PluginSearchTrack } from '../../types/plugin';
import {useSourcesService} from '../../plugin-host/ui/context';
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
const artworkResources=createArtworkResources(ctx);
const sources=useSourcesService();
const props = defineProps<{ initialQuery: string; searchUI: SourceSearchUIService }>();
defineOptions({ inheritAttrs: false });
const emit = defineEmits<{ close: []; select: [image: string] }>();
const state = useSourceSearch({ defaultQuery: () => props.initialQuery, capability: 'covers' });
const { lyricSearchQuery: query, lyricSearchProviderId: providerId, lyricSearchStatus: status, resolvingLyricTrackKey: resolving } = state;
let dialog: SourceSearchDialogHandle | undefined;
watch(() => ({
  label: '搜索封面', providerLabel: '封面来源', searchingText: '正在搜索封面...', zIndex: 400,
  query: query.value, providerId: providerId.value, providers: state.lyricSearchProviders.value,
  tabItems: state.lyricProviderTabItems.value, results: state.lyricSearchResults.value,
  status: status.value, isSearching: state.isSearchingPluginLyrics.value,
  isLoadingMore: state.isLoadingMorePluginLyrics.value, resolvingTrackKey: resolving.value,
  trackKey: state.lyricTrackKey, apply: select, close: () => emit('close'),
  scroll: state.handleLyricSearchResultsScroll, search: state.searchPluginLyrics,
  selectProvider: state.selectLyricSearchProvider, updateQuery(value: string) { query.value = value; },
}), options => { if(dialog)dialog.update(options);else dialog=props.searchUI.open(options); }, { immediate: true });
let active = true;
onScopeDispose(() => { active = false; dialog?.close(); });
const key = state.lyricTrackKey;
async function select(track: PluginSearchTrack) {
  if ((!track.artwork && !track.providerId.startsWith('mono-provider:')) || resolving.value) return;
  resolving.value = key(track);
  const request = query.value + providerId.value;
  try {
    let image: string;
    if(!track.artwork && track.providerId.startsWith('mono-provider:')){const source=sources.value;if(!source)throw new Error('Core sources service is unavailable');const cover=await source.resolveCover(track);if(!cover)throw new Error("暂无封面");image=/^https?:\/\//i.test(cover.url)?await artworkResources.samplingSource(cover.url):await artworkUrlDataUrl(cover.url);}
    else if (/^https?:\/\//i.test(track.artwork ?? '')) {
      image=await artworkResources.samplingSource(track.artwork ?? '');
    } else image = await artworkUrlDataUrl(track.artwork ?? '');
    if (!image) throw new Error('封面加载失败');
    if (active && request === query.value + providerId.value) emit('select', image);
  } catch (error) { if(active && request===query.value + providerId.value)status.value = String(error); }
  finally { if(active && request===query.value + providerId.value)resolving.value = null; }
}
onMounted(() => { void state.openLyricSearchDialog(); });
</script>
<template></template>
