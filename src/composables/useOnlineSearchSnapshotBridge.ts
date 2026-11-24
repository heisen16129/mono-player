import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { AppDiscoverSearchService, OnlineSearchSnapshot } from '../types/onlineSearch';

/** Compatibility reads/actions; the discovery plugin owns the search snapshot. */
export function useOnlineSearchSnapshotBridge(service: ShallowRef<AppDiscoverSearchService | undefined>) {
  const snapshot = shallowRef<ReturnType<AppDiscoverSearchService['getSnapshot']>>();
  let active = true;
  const stop = watch(service, (provider, _previous, cleanup) => {
    snapshot.value = provider?.getSnapshot();
    if (provider) cleanup(provider.subscribe(() => { snapshot.value = provider.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { active = false; stop(); });
  return {
    isOnlineSearchOpen: computed(() => snapshot.value?.isOpen ?? false),
    onlineSearchResults: computed(() => [...(snapshot.value?.results ?? [])]),
    onlineSearchError: computed(() => snapshot.value?.error ?? null),
    onlineSearchSnapshot: computed<OnlineSearchSnapshot>(() => ({ activeProviderId: snapshot.value?.activeProviderId ?? null,
      isOpen: snapshot.value?.isOpen ?? false, query: snapshot.value?.query ?? '', results: [...(snapshot.value?.results ?? [])] })),
    resetOnlineSearchSnapshot() { if (active) service.value?.reset(); },
    clearOnlineSearchError() { if (active) service.value?.setError(null); },
    captureOnlineSearchError() {
      const provider = service.value, origin = provider?.getSnapshot();
      return (message: string) => {
        if (active && provider && service.value === provider && provider.getSnapshot() === origin) provider.setError(message);
      };
    },
  };
}
