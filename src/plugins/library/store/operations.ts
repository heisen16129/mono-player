import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { libraryDirectories } from './projection';
import { nextTick, watch, type Ref } from 'vue';
import type { LibraryService } from '../types';
import type { PlaybackService } from '../../playback/types';
import type { LibraryStatistics } from '../../../types/library';
import type { Track } from '../../../types/music';
import { getErrorMessage } from '../../../utils/error';
import { resolveLocale } from '../../ui-language/i18n';
import { initializeScanPlayback } from '../../playback/store/scanPlayback';
import { preloadStartupCovers } from '../../track-cover/services/startupCovers';
import { displayPath, normalizePath } from '../../../utils/path';

interface LibraryOperationsOptions {
  libraryService: Ref<LibraryService | undefined>;
  playbackService: Ref<PlaybackService | undefined>;
  currentTrack: Ref<Track | null>;
  tracks: Ref<Track[]>;
  latestAddedTracks: Ref<Track[]>;
  filteredTracks: Ref<Track[]>;
  libraryStatistics: Ref<LibraryStatistics>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
  refreshLibraryStatistics: () => Promise<unknown>;
}

export function createLibraryOperations(options: LibraryOperationsOptions) {
  const { libraryService, playbackService, currentTrack, tracks, latestAddedTracks, filteredTracks,
    libraryStatistics, loading, error, refreshLibraryStatistics } = options;
  function requireLibrary() {
    if (!libraryService.value) throw new Error('Core library service is unavailable');
    return libraryService.value;
  }
  async function prepareStartupView() {
    await nextTick();
    await refreshLibraryStatistics();
    await preloadStartupCovers([
      ...filteredTracks.value.slice(0, 24),
      ...libraryStatistics.value.folders.flatMap(folder => folder.covers),
      ...(currentTrack.value ? [currentTrack.value] : []),
    ]);
  }

  let libraryLoadRevision=0;
  async function loadLibrary() {
    const revision=++libraryLoadRevision,provider=requireLibrary();
    const current=()=>revision===libraryLoadRevision && libraryService.value===provider;
    loading.value = true;
    error.value = null;

    try {
      await provider.state.refresh();
      if(!current())return;
    } catch (err) {
      const message = getErrorMessage(err);
      if (message.includes('Scan canceled')) {
        throw err;
      }
      if(current())error.value = message;
    } finally {
      if(current())loading.value = false;
    }
  }

  let scanTask:{provider:LibraryService;jobId:string}|undefined;
  let scanning=false,cancelScanRequested=false;
  function isLibraryScanning(){return scanning;}
  async function cancelLibraryScan() {
    if(!scanning)return false;
    cancelScanRequested=true;
    return scanTask ? scanTask.provider.cancelScan(scanTask.jobId) : true;
  }
  watch(libraryService,()=>{
    if(scanning){void cancelLibraryScan().catch(()=>{});loading.value=false;}
  },{flush:'sync'});
  async function scanLibrary(path = readSetting('musicDir')) {
    try { return await scanLibraries([path]); } catch { /* scanLibraries exposes the error in the store. */ }
  }

  async function scanLibraries(paths: string[], onFinished?: (canceled: boolean) => void) {
    const path = paths[paths.length - 1] ?? '';
    if (!path.trim()) {
      error.value = resolveLocale(readSetting('locale')) === 'en-US' ? 'Please select or enter a music folder first.' : '请先选择或输入音乐目录。';
      return;
    }

    if(scanning)throw new Error('A music scan is already running');
    const provider=requireLibrary(),current=()=>libraryService.value===provider;
    scanning=true;cancelScanRequested=false;loading.value=true;error.value=null;
    try {
      const registered = provider.state.getSnapshot().directories;
      const keys = new Set(registered.map(path => normalizePath(displayPath(path))));
      const missing = paths.filter(path => !keys.has(normalizePath(displayPath(path))));
      if (missing.length) await setMusicDirs([...registered, ...missing]);
      if(!current())throw new Error('Core library provider changed');
      const outcome = cancelScanRequested ? null : await provider.runScan(paths,current,jobId=>{
        scanTask={provider,jobId};
        if(cancelScanRequested)void provider.cancelScan(jobId).catch(()=>{});
      });
      const canceled = !outcome || outcome.status === 'canceled';
      if(!current())throw new Error('Core library provider changed');
      onFinished?.(canceled);
      const library = await provider.waitForRefresh(outcome?.scanRevision);
      if(!current())throw new Error('Core library provider changed');
      if(!currentTrack.value && !canceled && library.tracks.length) {
        const playback=playbackService.value;
        if(playback) {
          try {
            await initializeScanPlayback(playback,library.tracks);
          } catch(err) {
            if(current() && playbackService.value===playback)error.value=getErrorMessage(err);
          }
        }
      }
      return {canceled,tracks:tracks.value,musicDirs:readSetting('musicDirs'),musicDir:readSetting('musicDir')};
    } catch(err) {
      if(current())error.value=getErrorMessage(err);
      throw err;
    } finally {
      scanTask=undefined;scanning=false;
      if(current())loading.value=false;
    }
  }

  async function setMusicDirs(paths: string[]) {
    const provider=requireLibrary(),current=()=>libraryService.value===provider;
    const registered = provider.state.getSnapshot().directories;
    if (paths.length === registered.length && paths.every((path, index) =>
      normalizePath(displayPath(path)) === normalizePath(displayPath(registered[index])))) return;
    try {
      const result = await provider.setDirectories(paths);
      if(!current())return;
      libraryDirectories.value = result.musicDirs;
      tracks.value = result.tracks;
      latestAddedTracks.value = result.latestAddedTracks;
      await refreshLibraryStatistics();
    } catch (err) {
      if(current())error.value = getErrorMessage(err);
      throw err;
    }
  }

  return { prepareStartupView, loadLibrary, isLibraryScanning, cancelLibraryScan, scanLibrary, scanLibraries, setMusicDirs };
}
