import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Track } from '../../../types/music';
import type { QueueOrigin } from '../../../../packages/plugin-contracts/src/playback';
import type { TrackTableActionState } from '../types/trackTable';
import { usePlaybackTrack } from '../../playback/useTrack';
import { useTrackPlayback } from '../../playback/useTrackPlayback';
import { isSameQueueSource } from '../../playback/utils/queueSource';

export function useTrackTableActions(tracks: MaybeRefOrGetter<Track[]>, scrollToTrack: (id: number) => unknown, getOrigin?: () => QueueOrigin | undefined) {
  const { currentPlaybackTrack } = usePlaybackTrack();
  const playableTracks = computed(() => toValue(tracks).filter(track => Boolean(track.path)));
  const { play: playTrack } = useTrackPlayback(() => playableTracks.value, getOrigin);
  const locatedTrack = computed(() => {
    const current = currentPlaybackTrack.value;
    return current ? playableTracks.value.find(track => isSameQueueSource(track, current)) : undefined;
  });
  const actionState = computed<TrackTableActionState>(() => ({
    canPlayAll: playableTracks.value.length > 0,
    canLocateCurrentTrack: Boolean(locatedTrack.value),
  }));
  async function playAll() {
    if (playableTracks.value.length) await playTrack();
  }
  async function locateCurrentTrack() {
    if (locatedTrack.value) await scrollToTrack(locatedTrack.value.id);
  }
  return { playTrack, playAll, locateCurrentTrack, getActionState: () => actionState.value };
}
