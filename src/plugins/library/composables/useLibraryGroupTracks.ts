import { shallowRef, watch } from 'vue';
import type { CoreLibrary } from '../../../../packages/plugin-contracts/src/library';
import type { Track } from '../../../types/music';
import { usePlayerStore } from '../../../stores/player';
import { getErrorMessage } from '../../../utils/error';

export function useLibraryGroupTracks<Key>(
  group: () => Key | undefined,
  read: (library: CoreLibrary, key: Key, query: string) => Promise<Track[]>,
) {
  const player = usePlayerStore();
  const tracks = shallowRef<Track[]>([]);
  const error = shallowRef<string | null>(null);

  watch([group, () => player.query.trim(), player.getLibraryService, () => player.tracks],
    ([key, query, library], previous, cleanup) => {
      let active = true;
      error.value = null;
      if (key !== previous?.[0] || query !== previous?.[1] || library !== previous?.[2]) tracks.value = [];
      if (key === undefined || !library) return;
      const timer = setTimeout(async () => {
        try {
          const result = await read(library, key, query);
          if (active) tracks.value = result;
        } catch (cause) {
          if (active) error.value = getErrorMessage(cause);
        }
      }, query === previous?.[1] ? 0 : 100);
      cleanup(() => { active = false; clearTimeout(timer); });
    },
    { immediate: true, flush: 'sync' },
  );

  return { tracks, error };
}
