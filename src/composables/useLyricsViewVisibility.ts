import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import { useApplicationGatewayEvent } from './useApplicationGatewayEvent';
import type { RemoteContext } from '../plugins/remote-client/service';
import type { LyricsPresentation, LyricsPresentationSnapshot } from '../../packages/plugin-contracts/src/lyrics-presentation';

/** App bindings only; the lyrics plugin owns visibility and transition state. */
export function useLyricsViewVisibility(service: ShallowRef<LyricsPresentation | undefined>, context: ShallowRef<RemoteContext | undefined>) {
  const snapshot = shallowRef<LyricsPresentationSnapshot>();
  let active = true;
  const stop = watch(service, (current, _previous, cleanup) => {
    snapshot.value = current?.getSnapshot();
    if (current) cleanup(current.subscribe(() => { snapshot.value = current.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  let openedForWallpaper = false;
  const stopWallpaper = useApplicationGatewayEvent<boolean>(context, 'wallpaperChanged', payload => {
    if (!active) return;
    document.body.classList.toggle('mono-wallpaper-mode', payload);
    if (payload && !snapshot.value?.isLyricsOpen) {
      service.value?.toggle();
      openedForWallpaper = true;
    } else if (!payload && openedForWallpaper) {
      service.value?.close();
      openedForWallpaper = false;
    }
  }, gateway => gateway.call<boolean>('mono.desktop-access', 'readWallpaperMode', {}));
  onScopeDispose(() => {
    active = false;
    stop();
    stopWallpaper();
    document.body.classList.remove('mono-wallpaper-mode');
  });
  return {
    hasOpenedLyrics: computed(() => snapshot.value?.hasOpenedLyrics ?? false),
    isLyricsOpen: computed(() => snapshot.value?.isLyricsOpen ?? false),
    isLyricsTransitioning: computed(() => snapshot.value?.isLyricsTransitioning ?? false),
    isLibraryVisible: computed(() => snapshot.value?.isLibraryVisible ?? true),
    isLyricsDesktopTransparent: computed(() => snapshot.value?.isLyricsDesktopTransparent ?? false),
    closeLyricsView() { if (active) service.value?.close(); },
    toggleLyricsView() { if (active) service.value?.toggle(); },
    preloadLyricsView() { if (active) service.value?.preload(); },
  };
}
