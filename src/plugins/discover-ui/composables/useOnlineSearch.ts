import { mergePluginSearchTracks } from '../../sources/utils/trackKey';
import type {CoreSources} from '../../../../packages/plugin-contracts/src/sources';
import { ref,watch,onScopeDispose } from 'vue';
import {useSourcesService} from '../../../plugin-host/ui/context';
import { listPluginSearchProviders, searchPluginMusic } from '../../sources/services/musicSearch';
import { useSourceCatalog } from '../../sources/useCatalog';
import type { PluginSearchProvider, PluginSearchTrack } from '../../../types/plugin';

interface OnlineSearchOptions {
  loadMoreErrorFallback: () => string;
  normalizeErrorMessage: (error: unknown, fallback: string) => string;
  onError: (message: string) => void;
  searchErrorFallback: () => string;
}

export function useOnlineSearch({ loadMoreErrorFallback, normalizeErrorMessage, onError, searchErrorFallback }: OnlineSearchOptions) {
  const sources=useSourcesService();
  const { catalog } = useSourceCatalog(sources);
  const isOnlineSearchOpen = ref(false);
  const isOnlineSearching = ref(false);
  const isOnlineLoadingMore = ref(false);
  const onlineSearchQuery = ref('');
  const onlineSearchError = ref<string | null>(null);
  const onlineLoadMoreError = ref<string | null>(null);
  const onlineSearchProviders = ref<PluginSearchProvider[]>([]);
  const onlineSearchResults = ref<PluginSearchTrack[]>([]);
  const activeOnlineProviderId = ref<string | null>(null);
  let requestGeneration = 0;
  let active = true;
  let cursor: string | null = null;
  let sessionOwner:CoreSources|undefined;
  let searchAbort:AbortController|undefined;
  function cancelCurrentSearch(){
    searchAbort?.abort();searchAbort=undefined;
    cursor=null;sessionOwner=undefined;
  }
  const onlineSearchHasMore = ref(false);
  watch(() => catalog.value.music, providers => {
    if (isOnlineSearchOpen.value) onlineSearchProviders.value = providers;
  });

  watch(sources,()=>{closeOnlineSearchState();onlineSearchProviders.value=[];},{flush:'sync'});
  onScopeDispose(()=>{active=false;closeOnlineSearchState();});

  function closeOnlineSearchState() {
    requestGeneration += 1;
    cancelCurrentSearch();
    isOnlineSearching.value = false;
    isOnlineSearchOpen.value = false;
    onlineSearchError.value = null;
    onlineLoadMoreError.value = null;
    isOnlineLoadingMore.value = false;
    onlineSearchHasMore.value = false;
  }

  async function runOnlineSearch(keyword: string, providerId?: string | null) {
    if (!active) return;
    const query = keyword.trim();
    if (!query) return;

    const generation = ++requestGeneration;
    cancelCurrentSearch();
    onlineSearchQuery.value = query;
    isOnlineSearchOpen.value = true;
    isOnlineSearching.value = true;
    onlineSearchError.value = null;
    onlineLoadMoreError.value = null;
    onlineSearchResults.value = [];
    onlineSearchHasMore.value = false;
    isOnlineLoadingMore.value = false;

    try {
      const providers = await listPluginSearchProviders(sources.value);
      if (generation !== requestGeneration) return;
      onlineSearchProviders.value = providers;
      const enabledProviderIds = new Set(onlineSearchProviders.value.filter((provider) => provider.enabled).map((provider) => provider.id));
      const preferredProviderId = providerId ?? activeOnlineProviderId.value;
      const nextProviderId = preferredProviderId && enabledProviderIds.has(preferredProviderId)
        ? preferredProviderId
        : onlineSearchProviders.value.find((provider) => provider.enabled)?.id ?? null;
      activeOnlineProviderId.value = nextProviderId;
      if (!nextProviderId) throw new Error('没有启用支持音乐搜索的插件');
      sessionOwner=sources.value;searchAbort=new AbortController();
      const result = await searchPluginMusic(sessionOwner,query,nextProviderId,null,searchAbort.signal);
      if (generation !== requestGeneration) return;
      cursor = result.nextCursor;
      onlineSearchResults.value = result.tracks;
      onlineSearchHasMore.value = !result.isEnd;
    } catch (error) {
      if (generation !== requestGeneration) return;
      const message = normalizeErrorMessage(error, searchErrorFallback());
      onlineSearchError.value = message;
      onError(message);
    } finally {
      if (generation === requestGeneration) isOnlineSearching.value = false;
    }
  }

  async function selectOnlineProvider(providerId: string) {
    if (!active) return;
    if (activeOnlineProviderId.value === providerId || isOnlineSearching.value || isOnlineLoadingMore.value) return;
    activeOnlineProviderId.value = providerId;
    await runOnlineSearch(onlineSearchQuery.value, providerId);
  }

  async function loadMoreOnlineMusic(force = false) {
    if (!active) return;
    if (isOnlineSearching.value || isOnlineLoadingMore.value || !onlineSearchHasMore.value) return;
    if (!force && onlineLoadMoreError.value) return;
    const query = onlineSearchQuery.value.trim();
    if (!query || !activeOnlineProviderId.value) return;

    isOnlineLoadingMore.value = true;
    onlineLoadMoreError.value = null;
    const generation = requestGeneration;

    try {
      if (!cursor) return;
      const result = await searchPluginMusic(sessionOwner,query,activeOnlineProviderId.value,cursor,searchAbort?.signal);
      if (generation !== requestGeneration) return;
      onlineSearchResults.value = mergePluginSearchTracks(onlineSearchResults.value,result.tracks);
      cursor = result.nextCursor;
      onlineSearchHasMore.value = !result.isEnd;
    } catch (error) {
      if (generation !== requestGeneration) return;
      const message = normalizeErrorMessage(error, loadMoreErrorFallback());
      onlineLoadMoreError.value = message;
      onError(message);
    } finally {
      if (generation === requestGeneration) isOnlineLoadingMore.value = false;
    }
  }

  return {
    activeOnlineProviderId,
    closeOnlineSearchState,
    isOnlineLoadingMore,
    isOnlineSearching,
    isOnlineSearchOpen,
    loadMoreOnlineMusic,
    onlineLoadMoreError,
    onlineSearchError,
    onlineSearchHasMore,
    onlineSearchProviders,
    onlineSearchQuery,
    onlineSearchResults,
    runOnlineSearch,
    selectOnlineProvider,
  };
}
