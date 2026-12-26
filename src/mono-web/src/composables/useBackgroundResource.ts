import { defineComponent, h, inject, onScopeDispose, provide, shallowRef, watch, type Component, type InjectionKey } from 'vue';
import type { BackgroundMedia, BackgroundProfile, BackgroundResource, BackgroundSlot } from '../platform/backgroundMedia';

const MEDIA: InjectionKey<BackgroundMedia> = Symbol('mono.background-media.consumer');
export function withBackgroundMedia(component: Component, media: BackgroundMedia) {
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    provide(MEDIA, media);
    return () => h(component, attrs, slots);
  } });
}
export function useBackgroundMedia() {
  return inject(MEDIA, undefined);
}

export function useThemeResource(themeId: () => string, slot: 'preview' | 'background', path: () => string,
  enabled: () => boolean = () => true, getMedia?: () => BackgroundMedia | undefined) {
  const injected = useBackgroundMedia();
  const url = shallowRef('');
  watch([themeId, path, enabled, getMedia ?? (() => injected)], ([id, path, enabled, media], _, cleanup) => {
    let current = true;
    let resource: BackgroundResource | undefined;
    url.value = '';
    cleanup(() => { current = false; void resource?.close().catch(() => {}); });
    if (!enabled || !path) return;
    if (!media) return;
    void media.theme(id, slot, path).then(async next => {
      if (!current || next.path !== path) { await next.close().catch(() => {}); return; }
      resource = next; url.value = next.url;
    }).catch(() => {});
  }, { immediate: true });
  return url;
}
export function useConfiguredBackground(slot: () => BackgroundSlot | null, identity: () => string, saved: () => Promise<void>, image: () => boolean = () => false, profile: () => BackgroundProfile | undefined = () => undefined) {
  const media = useBackgroundMedia();
  const url = shallowRef('');
  const error = shallowRef('');
  const retry = shallowRef(0);
  watch([slot, identity], () => { retry.value = 0; }, { flush: 'sync' });
  watch([slot, identity, retry, image, profile], ([slot, , , , profile], _, cleanup) => {
    let current = true;
    let resource: BackgroundResource | undefined;
    error.value = '';
    if (!image()) url.value = '';
    cleanup(() => { current = false; void resource?.close().catch(() => {}); });
    if (!slot) { url.value = ''; return; }
    const path = identity();
    void (async () => {
      try {
        await saved();
        if (!current) return;
        if (!media) throw Error('Background media service unavailable');
        const next = await media.configured(slot, profile);
        if (!current) { await next.close().catch(() => {}); return; }
        if (next.path !== path) { await next.close().catch(() => {}); throw Error('Background settings have not been saved'); }
        resource = next; url.value = next.url;
      } catch { if (current) error.value = 'Background resource unavailable'; }
    })();
  }, { immediate: true });
  onScopeDispose(() => { url.value = ''; });
  return { url, error, fail() {
    if (!url.value) return;
    url.value = '';
    if (retry.value === 0) retry.value++;
    else error.value = 'Background resource unavailable';
  } };
}
