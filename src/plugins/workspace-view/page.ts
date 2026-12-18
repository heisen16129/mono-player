import { defineComponent, h, type Component, type ComputedRef } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import type { WorkspaceViewProps } from './types/workspace';

export type WorkspaceCollectionData = Pick<WorkspaceViewProps, 'activeCollection' | 'activePlaylistId' | 'libraryFilter' | 'libraryTitle' | 'tracks' | 'folderCollection'> & {
  error?: string | null;
  playlistCover?: string | null;
  statistics: { count: number; totalSeconds: number };
};
export function withWorkspacePage(component: Component, useCollection: () => ComputedRef<WorkspaceCollectionData>, workspacePageKey: string, coverEntry = 'default') {
  return defineComponent({ inheritAttrs: false, setup() {
    const player = usePlayerStore(), collection = useCollection();
    const { activeTrack, isPreparingActiveTrack } = usePlaybackTrack(), { isAudioPlaying } = usePlaybackClock();
    return () => {
      const { statistics, ...content } = collection.value;
      return h(component, { ...content, workspacePageKey, coverEntry,
        activeTrack: activeTrack.value, isPlaying: isAudioPlaying.value, isPlaylistView: Boolean(content.activePlaylistId),
        preparingTrackId: isPreparingActiveTrack.value ? activeTrack.value?.id ?? null : null,
        favoriteTrackIds: player.favoriteTrackIds, error: content.error ?? player.error, modelValue: player.query,
        libraryMeta: { ...statistics, minutes: Math.round(statistics.totalSeconds / 60) },
      } satisfies WorkspaceViewProps);
    };
  } });
}
