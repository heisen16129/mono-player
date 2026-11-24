import { computed, type ComputedRef } from 'vue';
import { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import { useArtworkResource } from './useArtworkResource';

interface PlayerDockCoverOptions {
  activeTrack: ComputedRef<Track | null>;
}

export function usePlayerDockCover({ activeTrack }: PlayerDockCoverOptions) {
  const player = usePlayerStore();
  const resource = useArtworkResource(() => activeTrack.value?.associatedArtwork ?? activeTrack.value?.artwork, () => activeTrack.value?.coverVersion, () => activeTrack.value?.id);
  const coverUrl = resource.url;

  const hasThemeBackground = computed(() => {
    return player.customThemes.some((theme) => theme.id === player.theme && Boolean(theme.background));
  });
  const dockStyle = computed(() => ({
    '--dock-cover-bg': coverUrl.value ? `url("${coverUrl.value}")` : undefined,
  }));


  return {
    coverUrl,
    dockStyle,
    handleCoverError: resource.fail,
    hasThemeBackground,
  };
}
