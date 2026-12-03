import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import { t } from '../../ui-language/i18n';
import type {CoreLibrary} from '../../../../packages/plugin-contracts/src/library';
import type { LibraryStatistics } from '../../../types/library';
import type { PlayerSettings, Track } from '../../../types/music';
import { getErrorMessage } from '../../../utils/error';

export function useLibraryStatistics({ library,tracks, settings, query, error }: {
  library:Readonly<Ref<CoreLibrary | undefined>>;
  tracks: Ref<Track[]>;
  settings: Ref<PlayerSettings>;
  query: Ref<string>;
  error: Ref<string | null>;
}) {
  const libraryStatistics = shallowRef<LibraryStatistics>({ albums: [], artists: [], artistCount: 0, artistTrackCount: 0, folders: [], folderTrackCount: 0 });
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function refreshLibraryStatistics(requestRevision = ++revision) {
    clearTimeout(timer);
    const service = library.value;
    if (!service) return;
    try {
      const next = await service.statistics({directories:[...settings.value.musicDirs],query:query.value,unknownArtist:t(settings.value.locale,'unknownArtist')});
      if (requestRevision === revision && library.value === service) libraryStatistics.value = next;
    } catch (err) {
      if (requestRevision === revision && library.value === service) error.value = getErrorMessage(err);
    }
  }

  watch(
    () => [library.value,tracks.value, settings.value.musicDirs, query.value, settings.value.locale],
    () => {
      const requestRevision = ++revision;
      clearTimeout(timer);
      if (!library.value) return;
      timer = setTimeout(() => refreshLibraryStatistics(requestRevision), 100);
    },
    { immediate: true, deep: true },
  );
  onScopeDispose(() => { ++revision; clearTimeout(timer); });
  return { libraryStatistics, refreshLibraryStatistics };
}
