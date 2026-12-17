import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { LyricsPresentation, LyricsPresentationSnapshot } from '../../../../packages/plugin-contracts/src/lyrics-presentation';

/** App bindings only; the lyrics plugin owns visibility and transition state. */
export function useLyricsViewVisibility(service: ShallowRef<LyricsPresentation | undefined>) {
  const snapshot = shallowRef<LyricsPresentationSnapshot>();
  const stop = watch(service, (current, _previous, cleanup) => {
    snapshot.value = current?.getSnapshot();
    if (current) cleanup(current.subscribe(() => { snapshot.value = current.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  return {
    homeFadeDuration: computed(() => {
      const state = snapshot.value;
      return (state?.isLyricsOpen ? state.homeTransitions?.open : state?.homeTransitions?.close)?.durationMs;
    }),
    moveBackground: computed(() => snapshot.value?.moveBackground !== false),
    hasOpenedLyrics: computed(() => snapshot.value?.hasOpenedLyrics ?? false),
    isLyricsOpen: computed(() => snapshot.value?.isLyricsOpen ?? false),
    isLyricsTransitioning: computed(() => snapshot.value?.isLyricsTransitioning ?? false),
    isLibraryVisible: computed(() => snapshot.value?.isLibraryVisible ?? true),
    isLyricsDesktopTransparent: computed(() => snapshot.value?.isLyricsDesktopTransparent ?? false),
  };
}
