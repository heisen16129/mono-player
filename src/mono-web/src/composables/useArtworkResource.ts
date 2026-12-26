import type { RemoteContext } from '../plugins/remote-client/service';
import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h, inject, onScopeDispose, nextTick, provide, ref, watch, type Component, type InjectionKey } from 'vue';
import { createArtworkResources, type ArtworkResources, type ArtworkResource } from '../plugins/track-cover/services/artworkResources';

const ARTWORK: InjectionKey<ArtworkResources> = Symbol('mono.artwork.consumer');
export function useArtworkResources(){return inject(ARTWORK,undefined);}
export function provideArtworkResources(resources: ArtworkResources) { provide(ARTWORK, resources); }
export function withArtwork(component: Component, ctx: Context | RemoteContext) {
  const resources = createArtworkResources(ctx);
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    provideArtworkResources(resources); return () => h(component, attrs, slots);
  } });
}
export function useArtworkResource(source: () => string | null | undefined, version: () => number | null | undefined = () => 0, trackId: () => number | undefined = () => undefined, enabled: () => boolean = () => true, preferOriginal: () => boolean = () => false, prepare?: (url: string, signal: AbortSignal) => Promise<void>) {
  const resources = inject(ARTWORK, undefined), url = ref(''), error = ref(false);
  let retry: (() => void) | undefined;
  let displayed: ArtworkResource | undefined, displayedSource: string | null | undefined;
  function clear() { url.value = ''; displayed?.release(); displayed = undefined; displayedSource = undefined; }
  onScopeDispose(clear);
  watch([source, version, trackId, enabled, preferOriginal], ([source, version, id, enabled, preferOriginal], _, cleanup) => {
    error.value = false; retry = undefined;
    const controller = new AbortController(); let cancelled = false, settled = false;
    cleanup(() => { cancelled = true; if (!settled) controller.abort(); });
    if (!source || !enabled) { clear(); return; }
    if (!prepare && displayedSource !== source) clear();
    if (!resources) { clear(); error.value = true; return; }
    const accept = async (next: ArtworkResource) => {
      try {
        if (prepare) await prepare(next.url, controller.signal);
        if (cancelled) { next.release(); return; }
        settled = true;
        const previous = displayed;
        displayed = next; displayedSource = source; url.value = next.url;
        // Release the previous address only after Vue has updated the image.
        await nextTick(); previous?.release();
      } catch (error) { next.release(); throw error; }
    };
    retry = () => {
      if (cancelled || !url.value) return;
      const fallback = displayed?.retry;
      clear();
      if (!fallback) { error.value = true; return; }
      settled = false;
      void fallback().then(accept).catch(() => { if (!cancelled) { settled = true; error.value = true; } });
    };
    void resources.acquire(source, version, id, preferOriginal, controller.signal).then(accept).catch(() => {
      if (!cancelled) { settled = true; clear(); error.value = true; }
    });
  }, { immediate: true });
  return { url, error, fail() { retry?.(); } };
}
