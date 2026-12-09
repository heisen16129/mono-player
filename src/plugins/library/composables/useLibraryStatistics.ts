import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import { t } from '../../ui-language/i18n';
import type {CoreLibrary} from '../../../../packages/plugin-contracts/src/library';
import type { LibraryStatistics } from '../../../types/library';
import type { Track } from '../../../types/music';
import { getErrorMessage } from '../../../utils/error';

export function useLibraryStatistics({ library,tracks, error }: {
  library:Readonly<Ref<CoreLibrary | undefined>>;
  tracks: Ref<Track[]>;
  error: Ref<string | null>;
}) {
  const groups = shallowRef<LibraryStatistics>({ albums: [], artists: [], artistCount: 0, artistTrackCount: 0, folders: [], folderTrackCount: 0 });
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function refreshLibraryStatistics(requestRevision = ++revision, cause?: object) {
    clearTimeout(timer);
    const service = library.value;
    if (!service) return;
    console.info('[library-statistics] request', { requestRevision, cause: cause ?? 'explicit refresh' });
    try {
      const next = await service.statistics({directories:[...readSetting('musicDirs')],query:'',unknownArtist:t(readSetting('locale'),'unknownArtist')});
      if (requestRevision === revision && library.value === service) groups.value = next;
    } catch (err) {
      if (requestRevision === revision && library.value === service) error.value = getErrorMessage(err);
    }
  }

  watch(
    () => [library.value,tracks.value, readSetting('musicDirs'), readSetting('locale')] as const,
    (current, previous) => {
      const requestRevision = ++revision;
      clearTimeout(timer);
      if (!library.value) return;
      const cause = {
        initial: previous === undefined,
        libraryChanged: current[0] !== previous?.[0],
        tracksReplaced: current[1] !== previous?.[1],
        directoriesReplaced: current[2] !== previous?.[2],
        localeChanged: current[3] !== previous?.[3],
      };
      timer = setTimeout(() => refreshLibraryStatistics(requestRevision, cause), 100);
    },
    { immediate: true, deep: true },
  );
  onScopeDispose(() => { ++revision; clearTimeout(timer); });
  return { libraryStatistics: groups, refreshLibraryStatistics };
}
