import { mergePluginSearchTracks } from '../sources/utils/trackKey';
import type {CoreSources} from '../../../packages/plugin-contracts/src/sources';
import { computed,ref,shallowRef,watch,onScopeDispose } from 'vue';
import {useSourcesService} from '../../plugin-host/ui/context';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../sources/events';

import type { PluginSearchProvider, PluginSearchTrack } from '../../types/plugin';
import { getErrorMessage } from '../../utils/error';
import { pluginSearchTrackKey } from '../sources/utils/trackKey';

interface LyricsSearchOptions {
  capability?: 'lyrics' | 'covers';
  defaultQuery: () => string;
}

export function useSourceSearch({ defaultQuery, capability = 'lyrics' }: LyricsSearchOptions) {
  const sources=useSourcesService();
  const available = computed(() => Boolean(sources.value));
  watch(available, value => { if (!value) closeLyricSearchDialog(); });
  const isSearchDialogOpen = ref(false);
  const lyricSearchQuery = ref('');
  const lyricSearchResults = shallowRef<PluginSearchTrack[]>([]);
  const lyricSearchProviders = shallowRef<PluginSearchProvider[]>([]);
  const lyricSearchProviderId = ref<string | null>(null);
  const lyricSearchStatus = ref('');
  const isSearchingPluginLyrics = ref(false);
  const isLoadingMorePluginLyrics = ref(false);
  let cursor: string | null = null;
  let sessionOwner:CoreSources|undefined;
  let searchAbort:AbortController|undefined;
  function cancelCurrentSearch(){
    searchAbort?.abort();searchAbort=undefined;
    cursor=null;sessionOwner=undefined;
  }
  let submittedQuery = '';
  const isLyricSearchEnd = ref(true);
  const resolvingLyricTrackKey = ref<string | null>(null);
  let lyricSearchRequestId = 0;
  let providerRevision = 0;

  watch(sources,()=>{closeLyricSearchDialog();lyricSearchProviders.value=[];lyricSearchResults.value=[];},{flush:'sync'});
  const stopAvailability = usePluginContext().on('mono/sources/changed', () => {
    if (!isSearchDialogOpen.value || !sources.value) return;
    void refreshProviders().catch(error => {
      if (isSearchDialogOpen.value) lyricSearchStatus.value = getErrorMessage(error);
    });
  });
  onScopeDispose(()=>{stopAvailability();closeLyricSearchDialog();});

  const lyricProviderTabItems = computed(() => [
    { id: null, label: '全部' },
    ...lyricSearchProviders.value.map((provider) => ({ id: provider.id, label: provider.name, disabled: !provider.enabled })),
  ].filter((item) => item.id !== null));

  function lyricTrackKey(track: PluginSearchTrack) {
    return pluginSearchTrackKey(track);
  }

  function resetLyricSearchPaging() {
    cancelCurrentSearch();
    submittedQuery = '';
    isLyricSearchEnd.value = true;
    isLoadingMorePluginLyrics.value = false;
  }

  function nextLyricSearchRequestId() {
    lyricSearchRequestId += 1;
    return lyricSearchRequestId;
  }

  async function refreshProviders() {
    const revision = ++providerRevision;
    const providers = await sources.value!.listSources({capability});
    if (revision !== providerRevision || !isSearchDialogOpen.value) return;
    lyricSearchProviders.value = providers;
    const selected = lyricSearchProviderId.value;
    if (providers.some(provider => provider.enabled && provider.id === selected)) return;
    lyricSearchProviderId.value = providers.find(provider => provider.enabled)?.id ?? null;
    if (selected || lyricSearchQuery.value) await searchPluginLyrics();
  }

  async function openLyricSearchDialog() {
    if (!available.value) return;
    lyricSearchQuery.value = defaultQuery();
    lyricSearchResults.value = [];
    lyricSearchStatus.value = '';
    resetLyricSearchPaging();
    resolvingLyricTrackKey.value = null;
    nextLyricSearchRequestId();
    lyricSearchProviderId.value = null;
    isSearchingPluginLyrics.value = false;
    isSearchDialogOpen.value = true;

    try {
      await refreshProviders();
    } catch (error) {
      if (!isSearchDialogOpen.value) return;
      lyricSearchStatus.value = getErrorMessage(error);
    }
  }

  function closeLyricSearchDialog() {
    providerRevision++;
    isSearchDialogOpen.value = false;
    isSearchingPluginLyrics.value = false;
    cancelCurrentSearch();
    isLoadingMorePluginLyrics.value = false;
    resolvingLyricTrackKey.value = null;
    nextLyricSearchRequestId();
  }

  async function selectLyricSearchProvider(providerId: string | null) {
    if (!providerId || providerId === lyricSearchProviderId.value) return;
    lyricSearchResults.value = [];
    lyricSearchProviderId.value = providerId;
    await searchPluginLyrics();
  }

  async function searchPluginLyrics() {
    const query = lyricSearchQuery.value.trim();
    const providerId = lyricSearchProviderId.value;
    const requestId = nextLyricSearchRequestId();
    if (!query || !providerId) {
      isSearchingPluginLyrics.value = false;
      lyricSearchResults.value = [];
      lyricSearchStatus.value = !query ? '请输入歌曲名或歌手' : (capability === 'lyrics' ? '没有启用支持歌词搜索的插件' : '没有启用支持封面搜索的插件');
      resetLyricSearchPaging();
      return;
    }

    isSearchingPluginLyrics.value = true;
    lyricSearchStatus.value = '';
    cancelCurrentSearch();
    submittedQuery = '';
    isLyricSearchEnd.value = true;
    isLoadingMorePluginLyrics.value = false;
    try {
      sessionOwner=sources.value;searchAbort=new AbortController();
      const result = await sessionOwner!.search({capability,keyword:query,sourceId:providerId},{signal:searchAbort.signal});
      if (requestId !== lyricSearchRequestId) return;
      cursor = result.nextCursor;
      submittedQuery = query;
      lyricSearchResults.value = result.tracks;
      isLyricSearchEnd.value = result.isEnd;
      if (result.tracks.length === 0) {
        lyricSearchStatus.value = '没有找到匹配歌曲';
      }
    } catch (error) {
      if (requestId !== lyricSearchRequestId) return;
      isLyricSearchEnd.value = true;
      lyricSearchStatus.value = getErrorMessage(error);
    } finally {
      if (requestId === lyricSearchRequestId) {
        isSearchingPluginLyrics.value = false;
      }
    }
  }

  async function loadMorePluginLyrics() {
    const providerId = lyricSearchProviderId.value;
    if (!cursor || !providerId || isSearchingPluginLyrics.value || isLoadingMorePluginLyrics.value || isLyricSearchEnd.value) return;

    isLoadingMorePluginLyrics.value = true;
    lyricSearchStatus.value = '';
    const requestId = lyricSearchRequestId;
    try {
      const result = await sessionOwner!.search({capability,keyword:submittedQuery,sourceId:providerId,cursor},{signal:searchAbort?.signal});
      if (requestId !== lyricSearchRequestId) return;
      lyricSearchResults.value = mergePluginSearchTracks(lyricSearchResults.value,result.tracks);
      cursor = result.nextCursor;
      isLyricSearchEnd.value = result.isEnd;
    } catch (error) {
      if (requestId !== lyricSearchRequestId) return;
      lyricSearchStatus.value = getErrorMessage(error);
    } finally {
      if (requestId === lyricSearchRequestId) {
        isLoadingMorePluginLyrics.value = false;
      }
    }
  }

  function handleLyricSearchResultsScroll(event: Event) {
    const target = event.currentTarget as HTMLElement;
    const remaining = target.scrollHeight - target.scrollTop - target.clientHeight;
    if (remaining < 96) {
      void loadMorePluginLyrics();
    }
  }

  return {
    closeLyricSearchDialog,
    handleLyricSearchResultsScroll,
    isLoadingMorePluginLyrics,
    isSearchDialogOpen,
    isSearchingPluginLyrics,
    lyricProviderTabItems,
    lyricSearchProviderId,
    lyricSearchProviders,
    lyricSearchQuery,
    lyricSearchResults,
    lyricSearchStatus,
    lyricTrackKey,
    openLyricSearchDialog,
    resolvingLyricTrackKey,
    searchPluginLyrics,
    selectLyricSearchProvider,
  };
}
