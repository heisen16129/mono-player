import { bindLibraryProjection } from '../plugins/library/store/projection';
import { createLibraryOperations } from '../plugins/library/store/operations';
import type { FavoriteService } from '../plugins/favorite-service/types';
import type { PlaylistService } from '../plugins/playlist-service/types';
import settingsFields from '../../packages/plugin-contracts/src/settings-fields.json';
import { useLibrarySearch } from '../plugins/library/composables/useLibrarySearch';
import { useLibraryStatistics } from '../plugins/library/composables/useLibraryStatistics';
import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import type { LibraryService } from '../plugins/library/types';
import type { PlaybackService } from '../plugins/playback/types';
import type { RemoteContext } from '../plugins/remote-client/service';
import type { AppTheme, CustomTheme, PlayerSettings, Track } from '../types/music';
import { getErrorMessage } from '../utils/error';
import { fallbackSettings } from './player/constants';
import { createPlayerFavoriteActions } from '../plugins/favorite-service/store/favoriteActions';
import { createPlayerPlaylistActions } from '../plugins/playlist-service/store/playlistActions';
import { createPlayerPlaybackState } from '../plugins/playback/store/playbackState';
import { createRecentPlayedActions } from '../plugins/library/store/recentPlayed';
import { createPlayerSettingsActions } from './player/settingsActions';
import { createPlayerThemeController } from '../plugins/theme-ui/store/theme';
import { createPlayerSettingsPersistence } from './player/settingsPersistence';

export const usePlayerStore = defineStore('player', () => {
  const applicationContext=shallowRef<RemoteContext>();
  let contextRevision=0,stopSettings:(()=>Promise<void>)|undefined,stopTheme:(()=>void)|undefined;
  function setApplicationContext(service:RemoteContext|undefined){
    if(applicationContext.value===service)return;
    const revision=++contextRevision;void stopSettings?.().catch(console.warn);stopSettings=undefined;stopTheme?.();stopTheme=undefined;
    applicationContext.value=service;
    if(!service)return;
    stopTheme=service.get('mono.theme-ui')?.subscribe(snapshot=>{if(contextRevision===revision)receiveTheme(snapshot);});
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
  const listThemes=()=>{const service=requireApplicationContext().get('mono.theme-ui');if(!service)throw Error('UI theme service is unavailable');return service.listThemes();};
  const playbackService = shallowRef<PlaybackService>();
  function setPlaybackService(service:PlaybackService | undefined) {playbackService.value=service;}
  function getPlaybackService() {return playbackService.value;}
  function requirePlayback() {
    if (!playbackService.value) throw new Error('Core playback service is unavailable');
    return playbackService.value;
  }
  const favoriteService = shallowRef<FavoriteService>();
  function setFavoriteService(service: FavoriteService | undefined) { favoriteService.value = service; }
  const playlistService = shallowRef<PlaylistService>();
  function setPlaylistService(service: PlaylistService | undefined) { playlistService.value = service; }
  const libraryService = shallowRef<LibraryService>();
  function setLibraryService(service:LibraryService|undefined) { libraryService.value = service; }
  function requireLibrary() {
    if (!libraryService.value) throw new Error('Core library service is unavailable');
    return libraryService.value;
  }
  const readLibraryTracks = () => requireLibrary().list();
  const tracks = shallowRef<Track[]>([]);
  const latestAddedTracks = shallowRef<Track[]>([]);
  bindLibraryProjection(libraryService, tracks, latestAddedTracks, () => settings.value);
  const { currentTrack, queue, currentSource } = createPlayerPlaybackState(playbackService);
  const customThemes = shallowRef<CustomTheme[]>([]);
  const theme=ref<AppTheme>('blueWhite');
  const query = ref('');
  const loading = ref(false);
  const error = ref<string | null>(null);
  const settings = ref<PlayerSettings>(fallbackSettings);
  const { libraryStatistics, refreshLibraryStatistics } = useLibraryStatistics({ library:libraryService,tracks, settings, query, error });
  const { reloadThemes,addCustomTheme,receiveTheme,removeCustomTheme,setTheme } = createPlayerThemeController({
    context:()=>applicationContext.value,theme,customThemes,onSettingsError:err=>{error.value=getErrorMessage(err);},
  });
  const writableSettingsFields=Object.fromEntries(Object.entries(settingsFields).filter(([namespace])=>namespace!=='mono.ui-language'));
  const {persistSettings,whenSettingsSaved,markSettingsLoaded,receiveSettings}=createPlayerSettingsPersistence({
    fields:writableSettingsFields,
    context:()=>applicationContext.value,settings,onSettingsError:err=>{error.value=getErrorMessage(err);},
  });

  const { favoriteStatistics, favoriteTracks, favoriteTrackIds, isFavorite, toggleFavorite, addFavoriteTrack, reloadFavorites } = createPlayerFavoriteActions({
    error,favoriteService,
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
    setLyricsDockMode,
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
  } = createPlayerPlaylistActions({ error,playlistService });

  const { prepareStartupView, loadLibrary, isLibraryScanning, cancelLibraryScan, scanLibrary, scanLibraries, setMusicDirs } = createLibraryOperations({
    libraryService, playbackService, currentTrack, tracks, latestAddedTracks, filteredTracks,
    libraryStatistics, settings, loading, error, refreshLibrarySearch, refreshLibraryStatistics,
  });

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
    query,
    queue,
    settings,
    customThemes,
    theme,
    tracks,
    latestAddedTracks,
    libraryStatistics,
    hydratePersistedState,
    reloadFavorites,
    recentPlayedTracks,
    reloadRecentlyPlayed,
    playlists,
    reloadPlaylists,
    loadLibrary,
    setFavoriteService,
    getFavoriteService: () => favoriteService.value,
    setPlaylistService,
    getPlaylistService: () => playlistService.value,
    setLibraryService,
    getLibraryService:() => libraryService.value,
    setApplicationContext,
    setPlaybackService,
    getPlaybackService,
    requirePlayback,
    readLibraryTracks,
    isFavorite,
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
    setLyricsDockMode,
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
  };
});
