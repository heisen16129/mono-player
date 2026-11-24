import settingsFields from '../../packages/plugin-contracts/src/settings-fields.json';
import { preloadStartupCovers } from '../services/startupCovers';
import { useLibrarySearch } from '../composables/useLibrarySearch';
import { useLibraryStatistics } from '../composables/useLibraryStatistics';
import { defineStore } from 'pinia';
import { nextTick, ref, shallowRef, watch } from 'vue';
import { resolveLocale } from '../i18n';
import { runLibraryScan } from '../services/libraryScan';
import type {CoreLibrary} from '../../packages/plugin-contracts/src/library';
import type {CorePlayback,PlaybackQueueSnapshot} from '../../packages/plugin-contracts/src/playback';
import type { RemoteContext } from '../plugins/remote-client/service';
import type { AppTheme, CustomTheme, PlaybackMode, PlaybackSession, PlayerSettings, Track } from '../types/music';
import { getErrorMessage } from '../utils/error';
import {
  fallbackSettings,
} from './player/constants';
import { createPlayerFavoriteActions } from './player/favoriteActions';
import {
  dedupeTracksByPath,
} from './player/normalizers';
import { createPlayerPlaylistActions } from './player/playlistActions';
import { createPlayerPlaybackStateActions } from './player/playbackStateActions';
import { createRecentPlayedActions } from './player/recentPlayed';
import { createPlayerSettingsActions } from './player/settingsActions';
import { createPlayerThemeController } from './player/theme';
import { createPlayerSettingsPersistence } from './player/settingsPersistence';
import { initializeScanPlayback } from './player/scanPlayback';

export const usePlayerStore = defineStore('player', () => {
  const applicationContext=shallowRef<RemoteContext>();
  let contextRevision=0,stopSettings:(()=>Promise<void>)|undefined,stopTheme:(()=>void)|undefined;
  function setApplicationContext(service:RemoteContext|undefined){
    if(applicationContext.value===service)return;
    const revision=++contextRevision;void stopSettings?.().catch(console.warn);stopSettings=undefined;stopTheme?.();stopTheme=undefined;
    applicationContext.value=service;
    if(!service)return;
    stopTheme=service.get('mono.ui-theme')?.subscribe(snapshot=>{if(contextRevision===revision)receiveTheme(snapshot);});
    void service.remote['mono.settings'].$subscribe('changed',async data=>{
      const change=data as {namespace:string};
      if(!(change.namespace in writableSettingsFields))return;
      const value=await service.remote['mono.settings'].read<Partial<PlayerSettings>>({namespace:change.namespace});
      if(contextRevision===revision)receiveSettings(change.namespace,value);
    }).then(subscription=>{
      if(contextRevision!==revision){void subscription.close().catch(console.warn);return;}
      stopSettings=()=>subscription.close();void subscription.done.catch(error=>{if(contextRevision===revision)console.warn('Settings subscription failed',error);});
    }).catch(error=>{if(contextRevision===revision)console.warn('Settings subscription unavailable',error);});
  }
  function requireApplicationContext(){if(!applicationContext.value)throw new Error('Application plugin context is unavailable');return applicationContext.value;}
  const listThemes=()=>{const service=requireApplicationContext().get('mono.ui-theme');if(!service)throw Error('UI theme service is unavailable');return service.listThemes();};
  const playbackService = shallowRef<CorePlayback>();
  function setPlaybackService(service:CorePlayback | undefined) {playbackService.value=service;}
  function getPlaybackService() {return playbackService.value;}
  function requirePlayback() {
    if (!playbackService.value) throw new Error('Core playback service is unavailable');
    return playbackService.value;
  }
  const libraryService = shallowRef<CoreLibrary>();
  function setLibraryService(service:CoreLibrary|undefined) { libraryService.value = service; }
  function requireLibrary() {
    if (!libraryService.value) throw new Error('Core library service is unavailable');
    return libraryService.value;
  }
  const readLibraryTracks = () => requireLibrary().list();
  const tracks = shallowRef<Track[]>([]);
  const latestAddedTracks = shallowRef<Track[]>([]);
  const queue = ref<Track[]>([]);
  const currentTrack = ref<Track | null>(null);
  const customThemes = shallowRef<CustomTheme[]>([]);
  const theme=ref<AppTheme>('blueWhite');
  const query = ref('');
  const loading = ref(false);
  const error = ref<string | null>(null);
  const settings = ref<PlayerSettings>(fallbackSettings);
  const { libraryStatistics, refreshLibraryStatistics } = useLibraryStatistics({ library:libraryService,tracks, settings, query, error });
  const playbackMode = ref<PlaybackMode>('shuffle');
  const playbackSession = ref<PlaybackSession | null>(null);
  const { reloadThemes,addCustomTheme,receiveTheme,removeCustomTheme,setTheme } = createPlayerThemeController({
    context:()=>applicationContext.value,theme,customThemes,onSettingsError:err=>{error.value=getErrorMessage(err);},
  });
  const writableSettingsFields=Object.fromEntries(Object.entries(settingsFields).filter(([namespace])=>namespace!=='mono.ui-language'));
  const {persistSettings,whenSettingsSaved,markSettingsLoaded,receiveSettings}=createPlayerSettingsPersistence({
    fields:writableSettingsFields,
    context:()=>applicationContext.value,settings,onSettingsError:err=>{error.value=getErrorMessage(err);},
  });

  const { favoriteStatistics, favoriteTracks, favoriteTrackIds, isFavorite, toggleFavorite, addFavoriteTrack, reloadFavorites } = createPlayerFavoriteActions({
    error,library:libraryService,
  });

  const {
    currentSource,
    playbackModeLabel,
    setCurrentTrack,
    togglePlaybackMode,
  } = createPlayerPlaybackStateActions({
    currentTrack,
    playbackMode,
    settings,
  });

  const { recentPlayedTracks, reloadRecentlyPlayed } = createRecentPlayedActions(libraryService);

  const { refreshLibrarySearch, libraryListStatistics, libraryListTotals, filteredTracks, filteredLatestAddedTracks, filteredRecentPlayedTracks } = useLibrarySearch({
    library:libraryService,tracks, latestAddedTracks, recentPlayedTracks, query, error,
  });

  async function hydratePersistedState() {
    const [
      storedSettings,
      storedCustomThemes,
    ] = await Promise.all([
      Promise.all(Object.keys(settingsFields).map(namespace=>requireApplicationContext().remote['mono.settings'].read<Partial<PlayerSettings>>({namespace}))).then(values=>Object.assign({},...values) as PlayerSettings),
      listThemes(),
    ]);

    if (storedSettings) {
      settings.value = storedSettings;
    }

    if (storedCustomThemes) {
      receiveTheme(storedCustomThemes);
    }

    markSettingsLoaded();
  }

  async function hydratePlaybackSession() {
    const service=requirePlayback();
    const session=await service.readSession();
    if (playbackService.value===service) playbackSession.value=session;
  }


  const {
    setAudioCacheDir,
    setAudioCacheMaxMb,
    setCloseAction,
    setCrossfadePlayback,
    setDownloadDir,
    setAppShortcut,
    setEnableAppShortcuts,
    setEnableTrackCoverEdit,
    setEnableTrackDurationRefresh,
    setEnableTrackMetadataEdit,
    setFadePlayback,
    setLyricFontColor,
    setLyricEffectColor,
    setLyricFontSize,
    setAutoHideLyricsDock,
    setLyricsBackground,
    previewLyricsBackground,
    setOnlinePlaybackFailureAction,
    setQualityFallback,
    setSearchHistoryLimit,
    setSeamlessPlayback,
    setShowTrackCovers,
    setShowTrackNumbers,
    setSleepTimerAction,
    setSleepTimerMinutes,
    setUseThemeLyricColor,
  } = createPlayerSettingsActions({ persistSettings, settings });

  const {
    playlists,
    reloadPlaylists,
    addTrackToPlaylist,
    createPlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    renamePlaylist,
    updatePlaylistCover,
  } = createPlayerPlaylistActions({ error,library:libraryService });

  async function prepareStartupView() {
    await nextTick();
    await Promise.all([refreshLibrarySearch(), refreshLibraryStatistics(), reloadFavorites(), reloadPlaylists()]);
    await preloadStartupCovers([
      ...filteredTracks.value.slice(0, 24),
      ...libraryStatistics.value.folders.flatMap(folder => folder.tracks.slice(0, 4)),
      ...(currentTrack.value ? [currentTrack.value] : []),
    ]);
  }

  function restorePlaybackSession() {
    const session = playbackSession.value;
    if (!session?.currentTrack) {
      const first = tracks.value[0] ?? null;
      queue.value = [...tracks.value];
      currentTrack.value = first;
      return first ? { track: first, currentTime: 0 } : null;
    }

    queue.value = session.queueTracks;
    currentTrack.value = session.currentTrack;
    playbackMode.value = session.playbackMode;
    return session.currentTrack ? { track: session.currentTrack, currentTime: session.currentTime } : null;
  }

  let libraryLoadRevision=0;
  async function loadLibrary() {
    const revision=++libraryLoadRevision,provider=requireLibrary();
    const current=()=>revision===libraryLoadRevision && libraryService.value===provider;
    const previousQueue = queue.value;
    loading.value = true;
    error.value = null;

    try {
      const [all,latest]=await Promise.all([provider.list(),provider.latest()]);
      if(!current())return;
      tracks.value = dedupeTracksByPath(all);
      latestAddedTracks.value = dedupeTracksByPath(latest);
      if (queue.value === previousQueue) queue.value = [...tracks.value];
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

  let scanTask:{provider:CoreLibrary;jobId:string}|undefined;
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
    let playbackSnapshot:PlaybackQueueSnapshot|undefined;
    try {
      if(paths.some(path=>!settings.value.musicDirs.includes(path)))await setMusicDirs([...settings.value.musicDirs,...paths]);
      if(!current())throw new Error('Core library provider changed');
      let canceled=cancelScanRequested;
      if(!canceled)canceled=await runLibraryScan(provider,paths,current,jobId=>{
        scanTask={provider,jobId};
        if(cancelScanRequested)void provider.cancelScan(jobId).catch(()=>{});
      });
      if(!current())throw new Error('Core library provider changed');
      const [nextTracks,latest]=await Promise.all([provider.list(),provider.latest()]);
      if(!current())throw new Error('Core library provider changed');
      tracks.value=dedupeTracksByPath(nextTracks);
      latestAddedTracks.value=dedupeTracksByPath(latest);
      if(currentTrack.value) {
        const refreshed=tracks.value.find(track=>track.path===currentTrack.value?.path);
        if(refreshed)currentTrack.value=refreshed;
      } else if(!canceled && tracks.value.length) {
        const playback=playbackService.value;
        if(playback) {
          try {
            const snapshot=await initializeScanPlayback(playback,tracks.value,playbackMode.value,settings.value);
            if(current() && playbackService.value===playback)playbackSnapshot=snapshot;
            if(current() && playbackService.value===playback && !currentTrack.value) {
              queue.value=snapshot.tracks;
              currentTrack.value=snapshot.currentIndex===null ? null : snapshot.tracks[snapshot.currentIndex]??null;
            }
          } catch(err) {
            if(current() && playbackService.value===playback)error.value=getErrorMessage(err);
          }
        }
      }
      return {canceled,tracks:tracks.value,musicDirs:settings.value.musicDirs,musicDir:settings.value.musicDir,playbackSnapshot};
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
      await Promise.all([reloadFavorites(), reloadPlaylists(), reloadRecentlyPlayed(), refreshLibraryStatistics(), refreshLibrarySearch()]);
    } catch (err) {
      if(current())error.value = getErrorMessage(err);
      throw err;
    }
  }


  return {
    isLibraryScanning,
    whenSettingsSaved,
    currentSource,
    currentTrack,
    error,
    favoriteTrackIds,
    favoriteStatistics,
    favoriteTracks,
    libraryListStatistics,
    libraryListTotals,
    filteredTracks,
    filteredLatestAddedTracks,
    filteredRecentPlayedTracks,
    loading,
    playbackMode,
    playbackModeLabel,
    query,
    queue,
    settings,
    playbackSession,
    customThemes,
    theme,
    tracks,
    latestAddedTracks,
    libraryStatistics,
    hydratePersistedState,
    hydratePlaybackSession,
    reloadFavorites,
    recentPlayedTracks,
    reloadRecentlyPlayed,
    playlists,
    reloadPlaylists,
    loadLibrary,
    setLibraryService,
    getLibraryService:() => libraryService.value,
    setApplicationContext,
    setPlaybackService,
    getPlaybackService,
    requirePlayback,
    readLibraryTracks,
    isFavorite,
    setCurrentTrack,
    restorePlaybackSession,
    prepareStartupView,
    scanLibrary,
    cancelLibraryScan,
    scanLibraries,
    setMusicDirs,
    createPlaylist,
    deletePlaylist,
    renamePlaylist,
    updatePlaylistCover,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    setCloseAction,
    setSleepTimerAction,
    setSleepTimerMinutes,
    setLyricFontSize,
    setAutoHideLyricsDock,
    setUseThemeLyricColor,
    setLyricFontColor,
    setLyricEffectColor,
    setLyricsBackground,
    previewLyricsBackground,
    setDownloadDir,
    setAudioCacheDir,
    setAudioCacheMaxMb,
    setSearchHistoryLimit,
    setShowTrackNumbers,
    setShowTrackCovers,
    setEnableTrackMetadataEdit,
    setEnableTrackCoverEdit,
    setEnableTrackDurationRefresh,
    setQualityFallback,
    setOnlinePlaybackFailureAction,
    setSeamlessPlayback,
    setFadePlayback,
    setCrossfadePlayback,
    setEnableAppShortcuts,
    setAppShortcut,
    setTheme,
    reloadThemes,
    addCustomTheme,
    removeCustomTheme,
    toggleFavorite,
    addFavoriteTrack,
    togglePlaybackMode,
  };
});
