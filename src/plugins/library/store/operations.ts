import { nextTick, watch, type Ref } from 'vue';
import type { LibraryService } from '../types';
import type { PlaybackService } from '../../playback/types';
import type { PlayerSettings, Track } from '../../../types/music';
import { getErrorMessage } from '../../../utils/error';
import { resolveLocale } from '../../ui-language/i18n';
import { runLibraryScan } from '../services/libraryScan';
import { initializeScanPlayback } from '../../playback/store/scanPlayback';
import { preloadStartupCovers } from '../../track-cover/services/startupCovers';

interface LibraryOperationsOptions {
  libraryService: Ref<LibraryService | undefined>;
  playbackService: Ref<PlaybackService | undefined>;
  currentTrack: Ref<Track | null>;
  tracks: Ref<Track[]>;
  latestAddedTracks: Ref<Track[]>;
  filteredTracks: Ref<Track[]>;
  libraryStatistics: Ref<{ folders: { tracks: Track[] }[] }>;
  settings: Ref<PlayerSettings>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
  refreshLibrarySearch: () => Promise<unknown>;
  refreshLibraryStatistics: () => Promise<unknown>;
}

export function createLibraryOperations(options: LibraryOperationsOptions) {
  const { libraryService, playbackService, currentTrack, tracks, latestAddedTracks, filteredTracks,
    libraryStatistics, settings, loading, error, refreshLibrarySearch, refreshLibraryStatistics } = options;
  function requireLibrary() {
    if (!libraryService.value) throw new Error('Core library service is unavailable');
    return libraryService.value;
  }
  async function prepareStartupView() {
    await nextTick();
    await Promise.all([refreshLibrarySearch(), refreshLibraryStatistics()]);
    await preloadStartupCovers([
      ...filteredTracks.value.slice(0, 24),
      ...libraryStatistics.value.folders.flatMap(folder => folder.tracks.slice(0, 4)),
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
  async function scanLibrary(path = settings.value.musicDir) {
    try { return await scanLibraries([path]); } catch { /* scanLibraries exposes the error in the store. */ }
  }

  async function scanLibraries(paths: string[]) {
    const path = paths[paths.length - 1] ?? '';
    if (!path.trim()) {
      error.value = resolveLocale(settings.value.locale) === 'en-US' ? 'Please select or enter a music folder first.' : '请先选择或输入音乐目录。';
      return;
    }

    if(scanning)throw new Error('A music scan is already running');
    const provider=requireLibrary(),current=()=>libraryService.value===provider;
    scanning=true;cancelScanRequested=false;loading.value=true;error.value=null;
    try {
      if(paths.some(path=>!settings.value.musicDirs.includes(path)))await setMusicDirs([...settings.value.musicDirs,...paths]);
      if(!current())throw new Error('Core library provider changed');
      let canceled=cancelScanRequested;
      if(!canceled)canceled=await runLibraryScan(provider,paths,current,jobId=>{
        scanTask={provider,jobId};
        if(cancelScanRequested)void provider.cancelScan(jobId).catch(()=>{});
      });
      if(!current())throw new Error('Core library provider changed');
      await provider.state.refresh();
      if(!current())throw new Error('Core library provider changed');
      if(!currentTrack.value && !canceled && tracks.value.length) {
        const playback=playbackService.value;
        if(playback) {
          try {
            await initializeScanPlayback(playback,tracks.value,settings.value);
          } catch(err) {
            if(current() && playbackService.value===playback)error.value=getErrorMessage(err);
          }
        }
      }
      return {canceled,tracks:tracks.value,musicDirs:settings.value.musicDirs,musicDir:settings.value.musicDir};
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
    try {
      const result = await provider.setDirectories(paths);
      if(!current())return;
      settings.value.musicDirs = result.musicDirs;
      settings.value.musicDir = result.musicDir;
      tracks.value = result.tracks;
      latestAddedTracks.value = result.latestAddedTracks;
      await Promise.all([refreshLibraryStatistics(), refreshLibrarySearch()]);
    } catch (err) {
      if(current())error.value = getErrorMessage(err);
      throw err;
    }
  }

  return { prepareStartupView, loadLibrary, isLibraryScanning, cancelLibraryScan, scanLibrary, scanLibraries, setMusicDirs };
}
