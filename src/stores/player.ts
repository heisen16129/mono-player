import { bindLibraryProjection } from '../plugins/library/store/projection';
import { createLibraryOperations } from '../plugins/library/store/operations';
import type { FavoriteService } from '../plugins/favorite-service/types';
import type { PlaylistService } from '../plugins/playlist-service/types';
import { useLibrarySearch } from '../plugins/library/composables/useLibrarySearch';
import { useLibraryStatistics } from '../plugins/library/composables/useLibraryStatistics';
import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import type { LibraryService } from '../plugins/library/types';
import type { PlaybackService } from '../plugins/playback/types';
import type { RemoteContext } from '../plugins/remote-client/service';
import type { AppTheme, CustomTheme, Track } from '../types/music';
import { getErrorMessage } from '../utils/error';
import { createPlayerFavoriteActions } from '../plugins/favorite-service/store/favoriteActions';
import { createPlayerPlaylistActions } from '../plugins/playlist-service/store/playlistActions';
import { createPlayerPlaybackState } from '../plugins/playback/store/playbackState';
import { createRecentPlayedActions } from '../plugins/library/store/recentPlayed';
import { createPlayerThemeController } from '../plugins/theme-ui/store/theme';

export const usePlayerStore = defineStore('player', () => {
  const applicationContext=shallowRef<RemoteContext>();
  let contextRevision=0,stopTheme:(()=>void)|undefined;
  function setApplicationContext(service:RemoteContext|undefined){
    if(applicationContext.value===service)return;
    const revision=++contextRevision;stopTheme?.();stopTheme=undefined;
    applicationContext.value=service;
    if(!service)return;
    stopTheme=service.get('mono.theme-ui')?.subscribe(snapshot=>{if(contextRevision===revision)receiveTheme(snapshot);});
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
  bindLibraryProjection(libraryService, tracks, latestAddedTracks);
  const { currentTrack, queue, currentSource } = createPlayerPlaybackState(playbackService);
  const customThemes = shallowRef<CustomTheme[]>([]);
  const theme=ref<AppTheme>('blueWhite');
  const query = ref('');
  const loading = ref(false);
  const error = ref<string | null>(null);
  const { libraryStatistics, refreshLibraryStatistics } = useLibraryStatistics({ library:libraryService,tracks, query, error });
  const { reloadThemes,addCustomTheme,receiveTheme,removeCustomTheme,setTheme } = createPlayerThemeController({
    context:()=>applicationContext.value,theme,customThemes,onSettingsError:err=>{error.value=getErrorMessage(err);},
  });
  const { favoriteStatistics, favoriteTracks, favoriteTrackIds, isFavorite, toggleFavorite, addFavoriteTrack, reloadFavorites } = createPlayerFavoriteActions({
    error,favoriteService,
  });

  const { recentPlayedTracks, reloadRecentlyPlayed } = createRecentPlayedActions(libraryService);

  const { refreshLibrarySearch, libraryListStatistics, libraryListTotals, filteredTracks, filteredLatestAddedTracks, filteredRecentPlayedTracks } = useLibrarySearch({
    library:libraryService,tracks, latestAddedTracks, recentPlayedTracks, query, error,
  });

  async function loadStartupTheme() {
    receiveTheme(await listThemes());
  }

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
    libraryStatistics, loading, error, refreshLibrarySearch, refreshLibraryStatistics,
  });

  return {
    isLibraryScanning,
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
    customThemes,
    theme,
    tracks,
    latestAddedTracks,
    libraryStatistics,
    loadStartupTheme,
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
    setTheme,
    reloadThemes,
    addCustomTheme,
    removeCustomTheme,
    toggleFavorite,
    addFavoriteTrack,
  };
});
