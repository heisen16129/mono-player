<script setup lang="ts">
import { trackIdentityKey } from '../track-info/utils/identity';
import { computed, watchEffect, watch, shallowRef, onScopeDispose } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import { usePlaybackTrack } from '../playback/useTrack';
import { useSourceSearch } from '../source-search-ui/useSourceSearch';
import { useLyricsAssociation } from './useAssociation';
import type { SourceSearchDialogHandle } from '../source-search-ui/types';
import type {} from './index';
const ctx = usePluginContext(), service = ctx['mono.lyrics-search'];
const { activeTrack } = usePlaybackTrack();
const state = useSourceSearch({defaultQuery:()=>[activeTrack.value?.title,activeTrack.value?.artist].filter(Boolean).join(' ').trim()});
const { applyPluginLyrics } = useLyricsAssociation({activeTrack,closeLyricSearchDialog:state.closeLyricSearchDialog,
  lyricSearchStatus:state.lyricSearchStatus,lyricTrackKey:state.lyricTrackKey,resolvingLyricTrackKey:state.resolvingLyricTrackKey});
const request = shallowRef(service.search.getSnapshot());
onScopeDispose(service.search.subscribe(() => {request.value=service.search.getSnapshot();}));
watch(request, revision => {if(revision && service.search.consume())void state.openLyricSearchDialog();},{immediate:true});
watch(() => trackIdentityKey(activeTrack.value), () => state.closeLyricSearchDialog());
let dialog:SourceSearchDialogHandle|undefined;
const options = computed(() => ({label:'搜索歌词',providerLabel:'歌词来源',searchingText:'正在搜索歌词...',
  isLoadingMore:state.isLoadingMorePluginLyrics.value,isSearching:state.isSearchingPluginLyrics.value,
  providerId:state.lyricSearchProviderId.value,providers:state.lyricSearchProviders.value,query:state.lyricSearchQuery.value,
  resolvingTrackKey:state.resolvingLyricTrackKey.value,results:state.lyricSearchResults.value,status:state.lyricSearchStatus.value,
  tabItems:state.lyricProviderTabItems.value,trackKey:state.lyricTrackKey,apply:applyPluginLyrics,close:state.closeLyricSearchDialog,
  scroll:state.handleLyricSearchResultsScroll,search:state.searchPluginLyrics,selectProvider:state.selectLyricSearchProvider,
  updateQuery:(value:string)=>{state.lyricSearchQuery.value=value;},
}));
watchEffect(()=>{if(!state.isSearchDialogOpen.value){dialog?.close();dialog=undefined;return;}
  if(dialog)dialog.update(options.value);else dialog=ctx['mono.source-search.dialog'].open(options.value);
});
onScopeDispose(()=>dialog?.close());
</script>
<template></template>
