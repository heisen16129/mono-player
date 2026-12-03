import { watch, type Ref } from 'vue';
import type { LibraryService } from '../types';
import type { PlayerSettings, Track } from '../../../types/music';

export function bindLibraryProjection(libraryService: Ref<LibraryService | undefined>, tracks: Ref<Track[]>, latestAddedTracks: Ref<Track[]>, getSettings: () => PlayerSettings) {
  watch(libraryService, (service, _previous, cleanup) => {
    const sync = () => {
      const state = service?.state.getSnapshot();
      tracks.value = state?.tracks ?? []; latestAddedTracks.value = state?.latest ?? [];
      if (state) { getSettings().musicDirs = state.directories; getSettings().musicDir = state.directories[0] ?? ''; }
    };
    if (service) cleanup(service.state.subscribe(sync));
    sync();
  }, { flush: 'sync' });
}
