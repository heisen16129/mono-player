import { computed, onScopeDispose, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import type { PlaybackBarPresentation, PlaybackBarSnapshot } from '../../packages/plugin-contracts/src/playback-bar';
import type { Track } from '../types/music';

interface LyricsDockAutoHideOptions {
  activeTrack: ComputedRef<Track | null>;
  autoHideEnabled: ComputedRef<boolean>;
  isAudioPlaying: Ref<boolean>;
  isLyricsOpen: Ref<boolean>;
  rendererOwnsSurface: ComputedRef<boolean>;
}

/** Publishes application inputs; presentation state and timers belong to the plugin. */
export function useLyricsDockAutoHide(options: LyricsDockAutoHideOptions, service: ShallowRef<PlaybackBarPresentation | undefined>) {
  const snapshot = shallowRef<PlaybackBarSnapshot>();
  let active = true;
  const stopService = watch(service, (current, _previous, cleanup) => {
    snapshot.value = current?.getSnapshot();
    if (current) cleanup(current.subscribe(() => { snapshot.value = current.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  const stopInputs = watch(() => ({ service: service.value, context: {
    trackId: options.activeTrack.value?.id ?? null,
    playing: options.isAudioPlaying.value,
    lyricsOpen: options.isLyricsOpen.value,
    autoHideEnabled: options.autoHideEnabled.value,
    rendererOwnsSurface: options.rendererOwnsSurface.value,
  } }), ({ service: current, context }) => { current?.updateContext(context); }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { active = false; stopInputs(); stopService(); });
  return {
    isLyricsDockManuallyHidden: computed(() => snapshot.value?.manuallyHidden ?? false),
    hideLyricsDock() { if (active) service.value?.hide(); },
    showLyricsDock() { if (active) service.value?.show(); },
  };
}
