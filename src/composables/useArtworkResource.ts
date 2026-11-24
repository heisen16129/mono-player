import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h, inject, provide, ref, watch, type Component, type InjectionKey } from 'vue';
import { createArtworkResources, type ArtworkResources, type ArtworkResource } from '../services/artworkResources';

const ARTWORK: InjectionKey<ArtworkResources> = Symbol('mono.artwork.consumer');
export function useArtworkResources(){return inject(ARTWORK,undefined);}
export function provideArtworkResources(resources: ArtworkResources) { provide(ARTWORK, resources); }
export function withArtwork(component: Component, ctx: Context) {
  const resources = createArtworkResources(ctx);
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    provideArtworkResources(resources); return () => h(component, attrs, slots);
  } });
}
export function useArtworkResource(source: () => string | null | undefined, version: () => number | null | undefined = () => 0, trackId: () => number | undefined = () => undefined, enabled: () => boolean = () => true, preferOriginal: () => boolean = () => false) {
  const resources = inject(ARTWORK, undefined), url = ref(''), error = ref(false);
  let retry: (() => void) | undefined;
  watch([source, version, trackId, enabled, preferOriginal], ([source, version, id, enabled, preferOriginal], _, cleanup) => {
    url.value = ''; error.value = false; retry = undefined;
    const controller = new AbortController(); let resource: ArtworkResource | undefined;
    cleanup(() => { controller.abort(); resource?.release(); });
    if (!source || !enabled) return;
    if (!resources) { error.value = true; return; }
    const accept = (next: ArtworkResource) => {
      if (controller.signal.aborted) { next.release(); return; }
      resource?.release(); resource = next; url.value = next.url;
    };
    retry = () => {
      if (controller.signal.aborted || !url.value) return;
      const fallback = resource?.retry;
      url.value = '';
      resource?.release(); resource = undefined;
      if (!fallback) { error.value = true; return; }
      void fallback().then(accept).catch(() => { if (!controller.signal.aborted) error.value = true; });
    };
    void resources.acquire(source, version, id, preferOriginal, controller.signal).then(accept).catch(() => {
      if (!controller.signal.aborted) error.value = true;
    });
  }, { immediate: true });
  return { url, error, fail() { retry?.(); } };
}
