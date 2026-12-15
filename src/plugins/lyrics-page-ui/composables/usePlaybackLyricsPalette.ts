import { computed, onScopeDispose, ref, watch } from 'vue';
import { hostClient } from '../../../platform/host';
import { loadSettingsGroups } from '../../../plugin-host/ui/featureSettings';
import { useLyricsAppearance, lyricsAppearanceResolved } from '../../lyrics-renderers/composables/useLyricsAppearance';
import { useLyricsColors } from '../../lyrics-renderers/composables/useLyricsColors';
import { activeLyricsStyleId } from '../../lyrics-renderers/useSettings';
import { openLyricsPalettePublisher } from '../../lyrics-renderers/playbackPaletteChannel';

/** Lives on the persistent lyrics surface, not the conditionally mounted lyrics view. */
export function usePlaybackLyricsPalette(mainDemand: () => boolean, hydrateSelection: () => Promise<void>) {
  const appearance = useLyricsAppearance();
  const desktopDemand = ref(false), ready = ref(false);
  const demand = computed(() => mainDemand() || desktopDemand.value);
  const enabled = () => demand.value && ready.value && lyricsAppearanceResolved.value;
  const colors = useLyricsColors(true, { enabled });
  const palette = computed(() => ({ base: colors.base.value, highlight: colors.highlight.value, glow: colors.glow.value }));

  watch(demand, async (active, _, cleanup) => {
    if (!active || ready.value) return;
    let current = true;
    cleanup(() => { current = false; });
    try {
      await Promise.all([hydrateSelection(), loadSettingsGroups(['mono.lyrics-page-ui'])]);
      await appearance.hydrate();
      if (current) ready.value = true;
    } catch (error) { if (current) console.warn('Playback lyric colors could not be loaded', error); }
  }, { immediate: true });

  watch(activeLyricsStyleId, id => { if (demand.value) void appearance.hydrate(id).catch(console.warn); });

  if (hostClient.capabilities.nativeWindows && typeof BroadcastChannel !== 'undefined') {
    const publisher = openLyricsPalettePublisher(active => { desktopDemand.value = active; });
    watch(() => enabled() ? palette.value : undefined, publisher.publish, { immediate: true, flush: 'post' });
    onScopeDispose(publisher.close);
  }
  return palette;
}
