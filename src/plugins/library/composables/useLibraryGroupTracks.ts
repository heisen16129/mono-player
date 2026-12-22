import { computed, shallowRef, watch } from 'vue';
import type { CoreLibrary } from '../../../../packages/plugin-contracts/src/library';
import type { Track } from '../../../types/music';
import { usePlayerStore } from '../../../stores/player';
import { getErrorMessage } from '../../../utils/error';
import { filterLibraryTracks } from '../utils/search';

export function useLibraryGroupTracks<Key>(
  group: () => Key | undefined,
  read: (library: CoreLibrary, key: Key) => Promise<Track[]>,
) {
  const player = usePlayerStore();
  const groupTracks = shallowRef<Track[]>([]);
  const tracks = computed(() => filterLibraryTracks(groupTracks.value, player.query.trim().toLowerCase()));
  const error = shallowRef<string | null>(null);

  watch([group, player.getLibraryService, () => player.tracks],
    ([key, library], previous, cleanup) => {
      let active = true;
      error.value = null;
      if (key !== previous?.[0] || library !== previous?.[1]) groupTracks.value = [];
      if (key === undefined || !library) return;
      const timer = setTimeout(async () => {
        try {
          const result = await read(library, key);
          if (active) groupTracks.value = result;
        } catch (cause) {
          if (active) error.value = getErrorMessage(cause);
        }
      }, 0);
      cleanup(() => { active = false; clearTimeout(timer); });
    },
    { immediate: true, flush: 'sync' },
  );

  return { tracks, error };
}
