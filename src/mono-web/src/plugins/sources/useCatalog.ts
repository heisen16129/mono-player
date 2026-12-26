import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { SourcesService, SourceCatalog } from './types';

export function useSourceCatalog(sources: Readonly<Ref<SourcesService | undefined>>) {
  const catalog = shallowRef<SourceCatalog>({ music: [], lyrics: [] });
  let stop: (() => void) | undefined;
  watch(sources, service => {
    stop?.();
    const sync = () => { catalog.value = service?.catalog.getSnapshot() ?? { music: [], lyrics: [] }; };
    stop = service?.catalog.subscribe(sync); sync();
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => stop?.());
  return { catalog,
    hasMusicSourcePlugin: computed(() => catalog.value.music.some(provider => provider.enabled)),
    hasNativeSources: computed(() => [...catalog.value.music, ...catalog.value.lyrics].some(provider => provider.enabled)),
  };
}
