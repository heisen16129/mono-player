import { computed, type Ref } from 'vue';
import type { Track } from '../../types/music';
import { isRemoteTrack } from '../playback/utils/playback';
import { useNavigationState } from '../navigation/useState';

export function useLocalTrackMenu(track: Readonly<Ref<Track>>) {
  const navigation = useNavigationState();
  return computed(() => navigation.activeView.value === 'library'
    && navigation.activeCollection.value === 'all' && !navigation.activePlaylistId.value
    && navigation.activeLibraryFilter.value === 'all' && !track.value.sourceName && !isRemoteTrack(track.value));
}
