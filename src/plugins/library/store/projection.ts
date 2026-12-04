import { shallowRef, watch, type Ref } from 'vue';
import type { LibraryService } from '../types';
import type { Track } from '../../../types/music';

export const libraryDirectories = shallowRef<string[]>();

export function bindLibraryProjection(libraryService: Ref<LibraryService | undefined>, tracks: Ref<Track[]>, latestAddedTracks: Ref<Track[]>) {
  watch(libraryService, (service, _previous, cleanup) => {
    const sync = () => {
      const state = service?.state.getSnapshot();
      tracks.value = state?.tracks ?? []; latestAddedTracks.value = state?.latest ?? [];
      libraryDirectories.value = state?.directories;
    };
    if (service) cleanup(service.state.subscribe(sync));
    sync();
  }, { flush: 'sync' });
}
