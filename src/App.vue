<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { SlotOutlet } from './plugins/ui-renderer/renderer';
import PluginStartupOutlet from './plugin-host/startup/components/PluginStartupOutlet.vue';
import { usePlaybackQueueBridge } from './composables/usePlaybackQueueBridge';
import { useBuiltinUI } from './composables/useBuiltinUI';
import PluginUIRecovery from './plugin-host/ui/components/PluginUIRecovery.vue';
import PluginSurfaceBoundary from './plugin-host/ui/components/PluginSurfaceBoundary.vue';
import WindowControls from './plugins/window-controls/recovery';
import { hostClient } from './platform/host';
import { useActivePlaybackSeekActions } from './composables/useActivePlaybackSeekActions';
import { useActiveTrackState } from './composables/useActiveTrackState';
import { useActiveTrackUiState } from './composables/useActiveTrackUiState';
import { useAppBootstrap } from './composables/useAppBootstrap';
import { usePluginHostSync } from './composables/usePluginHostSync';
import { useAppDialogsBindings } from './composables/useAppDialogsBindings';
import { useAppMainContentSurfaceBindings } from './composables/useAppMainContentSurfaceBindings';
import { useAppPlayerSurfaceBindings } from './composables/useAppPlayerSurfaceBindings';
import { useAppRustPlaybackRuntime } from './composables/useAppRustPlaybackRuntime';
import { useContentNavigationActions } from './composables/useContentNavigationActions';
import { useCurrentPlaybackCoverEvents } from './composables/useCurrentPlaybackCoverEvents';
import { useDownloadController } from './composables/useDownloadController';
import { useDownloadedTrackActions } from './composables/useDownloadedTrackActions';
import { useExternalPlaybackEventBridge } from './composables/useExternalPlaybackEventBridge';
import { useFavoriteTrackActions } from './composables/useFavoriteTrackActions';
import { useLibraryCatalog } from './composables/useLibraryCatalog';
import { useLibraryNavigation } from './composables/useLibraryNavigation';
import { useLocalPlaybackActions } from './composables/useLocalPlaybackActions';
import { useLyricsDockAutoHide } from './composables/useLyricsDockAutoHide';
import { useLyricsRendererSettings } from './composables/useLyricsRendererSettings';
import { useLyricsRendererPreload } from './composables/useLyricsRendererPreload';
import { useLyricsViewVisibility } from './composables/useLyricsViewVisibility';
import { useMusicSourcePluginAvailability } from './composables/useMusicSourcePluginAvailability';
import { useNavigationAvailabilityGuards } from './composables/useNavigationAvailabilityGuards';
import { useOnlinePlaybackController } from './composables/useOnlinePlaybackController';
import { useOnlinePlaybackLookup } from './composables/useOnlinePlaybackLookup';
import { useOnlineQualityRefresh } from './composables/useOnlineQualityRefresh';
import { useOnlineSearchSnapshotBridge } from './composables/useOnlineSearchSnapshotBridge';
import { useOnlineToast } from './composables/useOnlineToast';
import { usePlaybackLyricsRuntime } from './composables/usePlaybackLyricsRuntime';
import { usePlaybackSessionRuntime } from './composables/usePlaybackSessionRuntime';
import { usePlaybackRuntimeState } from './composables/usePlaybackRuntimeState';
import { usePlayerErrorToast } from './composables/usePlayerErrorToast';
import { usePlaylistActions } from './composables/usePlaylistActions';
import { useScanFolders } from './composables/useScanFolders';
import { useAppShellState } from './composables/useAppShellState';
import { useSidebarCollapse } from './composables/useSidebarCollapse';
import { useTrackInteractionActions } from './composables/useTrackInteractionActions';
import { useTrackMetadataDialog } from './composables/useTrackMetadataDialog';
import { useTrayIntegration } from './composables/useTrayIntegration';
import { usePlayerStore } from './stores/player';
import type { AppContextMenuBindings, PlaylistContextMenuListeners, TrackContextMenuListeners } from './types/appContextMenus';
import type { AppDialogsHostListeners } from './types/appDialogs';
import type { AppSidebarOutletListeners, AppSidebarOutletProps } from './types/sidebar';
import type { PlayerDockController } from './types/playerDockController';
import {
  isRemoteTrack,
} from './utils/playback';

const builtinUI = useBuiltinUI();
const player = usePlayerStore();
watch(builtinUI.applicationContext,service=>player.setApplicationContext(service),{immediate:true,flush:'sync'});
watch(builtinUI.playback,service => player.setPlaybackService(service),{immediate:true,flush:'sync'});
watch(builtinUI.library,service=>player.setLibraryService(service),{immediate:true,flush:'sync'});
usePluginHostSync();
const isAppReady = ref(false);
const appPlayerSurfaceRef = ref<{ getController: () => PlayerDockController | null } | null>(null);
function bindPlayerSurface(instance: unknown) {
  appPlayerSurfaceRef.value = instance as typeof appPlayerSurfaceRef.value;
}
const {
  activeRenderer: activeLyricsRenderer,
  hydrateLyricsRendererSettings,
} = useLyricsRendererSettings(() => { const ctx = builtinUI.applicationContext.value; if (!ctx) throw new Error('Application context unavailable'); return ctx; });
const lyricsRendererOwnsSurface = computed(() => Boolean(activeLyricsRenderer.value?.ownsSurface));
type AppRustPlaybackRuntime = ReturnType<typeof useAppRustPlaybackRuntime>;
let appRustPlaybackRuntime: AppRustPlaybackRuntime;
const startRustPlaybackQueue = (...args: Parameters<AppRustPlaybackRuntime['startRustPlaybackQueue']>) => appRustPlaybackRuntime.startRustPlaybackQueue(...args);
const restoreRustPlaybackQueue = (...args: Parameters<AppRustPlaybackRuntime['restoreRustPlaybackQueue']>) => appRustPlaybackRuntime.restoreRustPlaybackQueue(...args);
const handleRustQueueSnapshot = (...args: Parameters<AppRustPlaybackRuntime['handleRustQueueSnapshot']>) => appRustPlaybackRuntime.handleRustQueueSnapshot(...args);
const playNextTrack = () => appRustPlaybackRuntime.playNextTrack();
const playPreviousTrack = () => appRustPlaybackRuntime.playPreviousTrack();
const handlePlaybackFailure = (...args: Parameters<AppRustPlaybackRuntime['handlePlaybackFailure']>) => appRustPlaybackRuntime.handlePlaybackFailure(...args);
const removeTrackFromRustQueue = (...args: Parameters<AppRustPlaybackRuntime['removeTrackFromRustQueue']>) => appRustPlaybackRuntime.removeTrackFromRustQueue(...args);
const togglePlaybackMode = () => appRustPlaybackRuntime.togglePlaybackMode();
const { isSidebarCollapsed } = useSidebarCollapse(builtinUI.layout);
const {
  closeLyricsView,
  hasOpenedLyrics,
  isLibraryVisible,
  isLyricsDesktopTransparent,
  isLyricsOpen,
  isLyricsTransitioning,
  preloadLyricsView,
  toggleLyricsView,
} = useLyricsViewVisibility(builtinUI.lyricsPresentation, builtinUI.applicationContext);
const {
  isAudioPlaying,
  playbackTime,
  seekRequestId,
  seekTime,
  togglePlaybackRequestId,
  updatePlaybackRunningState,
  updatePlaybackTime,
} = usePlaybackRuntimeState();
const requestPlaybackToggle = () => {
  togglePlaybackRequestId.value += 1;
};
const {
  showOnlineToast,
} = useOnlineToast(builtinUI.notifications);
usePlayerErrorToast({
  player,
  showToast: showOnlineToast,
});
const RUST_CROSSFADE_DURATION_MS = 3000;

const {
  clearOnlineSearchError,
  isOnlineSearchOpen,
  onlineSearchResults,
  resetOnlineSearchSnapshot,
  captureOnlineSearchError,
} = useOnlineSearchSnapshotBridge(builtinUI.discoverSearch);

let getDefaultArtistName = () => null as string | null;
const {
  activeArtistName,
  activeCollection,
  activeFolderPath,
  activeLibraryFilter,
  activePlaylistId,
  activeView,
  isLibraryPanelMode,
  openArtistFromTrack,
  openArtistsView,
  openDiscoverView,
  openDownloadsView,
  openFavoritesView,
  openFolder,
  openLibraryView,
  openPlaylistView,
  openPluginsView,
  openRecentAdded,
  openRecentAddedInLibrary,
  openRecentPlayedInLibrary,
  openRecentPlayed,
  openSettingsView,
  openThemeView,
  selectArtist,
} = useLibraryNavigation(() => getDefaultArtistName(), builtinUI.navigation);

const {
  hasThemeBackground,
  shouldShowLibraryResizeHandle,
} = useAppShellState({
  activeCollection,
  activeView,
  isLibraryPanelMode,
  player,
});

const {
  artistGroups,
  libraryMeta,
  libraryTitle,
  localFolderTrackCount,
  localFolders,
  recentAddedTrackCount,
  visibleTracks,
} = useLibraryCatalog({
  activeCollection,
  activeFolderPath,
  activeLibraryFilter,
  activePlaylistId,
  player,
});
getDefaultArtistName = () => artistGroups.value[0]?.name ?? null;

const {
  addTrackToPlaylist,
  chooseExistingPlaylistCover,
  closeContextMenus,
  confirmCreatePlaylist,
  deletePlaylist,
  choosePlaylistCover,
  openAddToPlaylistDialog,
  openCreatePlaylistDialog,
  openPlaylistContextMenu,
  openTrackContextMenu,
  openTrackFolder,
  queueTrackLast,
  queueTrackNext,
  removeTrackFromActivePlaylist,
  savePlaylistCoverCrop,
  startRenamePlaylist,
  tracksForPlaylist,
} = usePlaylistActions({
  trackInfo: builtinUI.trackInfo,
  playlistDialogs: builtinUI.playlistDialogs,
  contextMenus: builtinUI.contextMenus,
  activePlaylistId,
  onQueueSnapshot: (snapshot) => {
    handleRustQueueSnapshot(snapshot);
  },
  openLibraryView,
  player,
});

const {
  clearDownloadedItemRecord,
  deleteDownloadedItem,
  downloadItems,
  downloadedTrackKeys,
  downloadTrack,
  handleDownloadQueueEvent,
  isTrackDownloaded,
  isTrackDownloadPending,
  loadDownloadItems,
  openDownloadedItemFolder,
  pauseDownloadItem,
  pendingDownloadTrackKeys,
  resumeDownloadItem,
  retryDownloadItem,
} = useDownloadController({
  downloads:builtinUI.downloads,
  downloadsService:builtinUI.downloadsService,
  closeContextMenus,
  showToast: showOnlineToast,
});
const { hasMusicSourcePlugin,hasNativeSources } = useMusicSourcePluginAvailability(builtinUI.sources, builtinUI.applicationContext);
const sourcesEnabled=computed(()=>hasNativeSources.value);
const shouldShowDownloadsMenu = computed(() => sourcesEnabled.value || downloadItems.value.length > 0);

const {
  activeTrack,
  clearPreparingPlaybackState,
  currentPlaybackSource,
  currentPlaybackTrack,
  isPreparingActiveTrack,
  onlineActivePluginTrack,
  onlineActiveTrack,
  onlineActiveTrackKey,
  onlinePlaybackSource,
  onlinePreparingTrackKey,
  onlineResolvingTrackKey,
  rustPlaybackQueue,
  selectedTrack,
  shouldShowOnlineQuality,
} = useActiveTrackState({
  currentSource: computed(() => player.currentSource),
});

useCurrentPlaybackCoverEvents({
  currentPlaybackTrack,
  player,
  playbackService:builtinUI.playbackService,
});

useLyricsRendererPreload({
  presentation: builtinUI.lyricsPresentation,
  activeTrack,
  hasMountedLyrics: hasOpenedLyrics,
  hydrateRendererSettings: hydrateLyricsRendererSettings,
  isAppReady,
  mountLyrics: preloadLyricsView,
});

const {
  handleOnlineSearchStarted,
  openDiscoverMusicView,
  openLocalFolderFromPanel,
  openRecentAddedFromPanel,
  openRecentPlayedFromPanel,
  returnToLocalLibrary,
} = useContentNavigationActions({
  hasMusicSourcePlugin,
  sourcesEnabled: sourcesEnabled,
  onlineResolvingTrackKey,
  openDiscoverView,
  openFolder,
  openLibraryView,
  openRecentAddedInLibrary,
  openRecentPlayedInLibrary,
  resetOnlineSearchSnapshot,
});

useNavigationAvailabilityGuards({
  activeView,
  hasMusicSourcePlugin,
  sourcesEnabled: sourcesEnabled,
  returnToLocalLibrary,
  shouldShowDownloadsMenu,
});

const {
  buildOnlinePlaybackQueue,
  findPluginTrackForQueueTrack,
  getOnlineTrackKey,
} = useOnlinePlaybackLookup({
  activePluginTrack: onlineActivePluginTrack,
  onlineSearchResults,
});

const {
  openOnlineTrackContextMenu,
  queueTrackNextFromContext,
  selectTrack,
} = useTrackInteractionActions({
  selectedTrack,
  closeContextMenus,
  findPluginTrackForQueueTrack,
  openTrackContextMenu,
  queueTrackNext,
});

const {
  addDownloadedTrackToPlaylist,
  downloadActiveOnlineTrack,
  playDownloadedTrack,
  queueDownloadedTrackNext,
} = useDownloadedTrackActions({
  downloadItems,
  downloadTrack,
  getActiveDownloadOptions: () => ({
    preferredQuality: onlinePlaybackQuality.value || null,
    lyricFormat: playbackLyricFormat.value || null,
    trackLyrics: playbackLyricMetadata.value ?? onlineActiveTrack.value?.associatedLyrics ?? onlineActiveTrack.value?.lyrics ?? null,
  }),
  onlineActiveTrack,
  openAddToPlaylistDialog,
  queueTrackNext,
  rustPlaybackQueue,
  startRustPlaybackQueue,
});

const {
  addTrackToFavorites,
  isActiveTrackFavorite,
  toggleFavoriteForTrack,
  toggleFavoriteTrack,
} = useFavoriteTrackActions({
  activeCollection,
  activePlaylistId,
  activeTrack,
  closeContextMenus,
  player,
  removeTrackFromRustQueue,
});

const {
  onlinePlaybackQuality,
  onlinePlaybackQualityOptions,
} = useOnlineQualityRefresh({
  activePlaybackTrack: currentPlaybackTrack,
});

const {
  changeOnlinePlaybackQuality,
  playOnlineTrack,
} = useOnlinePlaybackController({
  player,
  playbackTime,
  rustPlaybackQueue,
  currentPlaybackTrack,
  onlineResolvingTrackKey,
  onlinePlaybackQuality,
  onlinePlaybackQualityOptions,
  buildOnlinePlaybackQueue,
  clearOnlineSearchError,
  getOnlineTrackKey,
  handleRustQueueSnapshot,
  handlePlaybackFailure,
  captureOnlineSearchError,
  startRustPlaybackQueue,
});

const {
  playFavoriteTracks,
  playQueueTrack,
  playTrack,
} = useLocalPlaybackActions({
  player,
  rustPlaybackQueue,
  visibleTracks,
  startRustPlaybackQueue,
});

const {
  hideLyricsDock,
  isLyricsDockManuallyHidden,
  showLyricsDock,
} = useLyricsDockAutoHide({
  activeTrack,
  autoHideEnabled: computed(() => player.settings.autoHideLyricsDock),
  isAudioPlaying,
  isLyricsOpen,
  rendererOwnsSurface: lyricsRendererOwnsSurface,
}, builtinUI.playbackBar);

const {
  activeLyricsViewStatus,
  broadcastCurrentDesktopLyricsState,
  changeLyricFormat,
  clearActiveTrackLyrics,
  loadLocalTrackLyricsInBackground,
  loadPlaybackTrackLyricsInBackground,
  lyricsViewState,
  openDesktopLyrics,
  playbackLyricFormat,
  playbackLyricFormats,
  playbackLyricMetadata,
  syncLyricsViewStateForTrack,
  toggleDesktopLyrics,
  updateActiveTrackLyrics,
} = usePlaybackLyricsRuntime({
  sources:builtinUI.sources,
  localLyricsSource: builtinUI.localLyricsSource,
  activeTrack,
  currentPlaybackTrack,
  getOnlineTrackKey,
  isAudioPlaying,
  isRemoteTrack,
  onlineActiveTrack,
  onlineActiveTrackKey,
  playbackTime,
  player,
  selectedTrack,
  showToast: showOnlineToast,
});
const {
  canChangeTrackCover,
  canEditTrackMetadata,
  canRefreshTrackDuration,
  isActiveOnlineTrackDownloaded,
  isActiveOnlineTrackDownloading,
  shouldShowActiveTrackDownload,
  shouldShowLyricFormat,
} = useActiveTrackUiState({
  activeCollection,
  activeLibraryFilter,
  activePlaylistId,
  activeTrack,
  activeView,
  onlineActivePluginTrack,
  onlineActiveTrack,
  playbackLyricFormats,
  sourcesEnabled: sourcesEnabled,
  trackMetadataEditingEnabled: computed(() => player.settings.enableTrackMetadataEdit),
  trackCoverEditingEnabled: computed(() => player.settings.enableTrackCoverEdit),
  trackDurationRefreshEnabled: computed(() => player.settings.enableTrackDurationRefresh),
  findPluginTrackForQueueTrack,
  isRemoteTrack,
  isTrackDownloaded,
  isTrackDownloadPending,
});

const {
  changeTrackCover,
  chooseTrackCoverImage,
  openTrackMetadataDialog,
  refreshLocalTrackDuration,
  saveCoverCrop,
  saveTrackMetadata,
} = useTrackMetadataDialog({
  trackInfo: builtinUI.trackInfo,
  dialogs: builtinUI.trackDialogs,
  canChangeTrackCover,
  canEditTrackMetadata,
  canRefreshTrackDuration,
  closeContextMenus,
  currentPlaybackTrack,
  isAudioPlaying,
  onlineActiveTrack,
  player,
  rustPlaybackQueue,
  selectedTrack,
  showToast: showOnlineToast,
});

const {
  restorePlaybackRequestId,
  restorePlaybackTime,
  restoreSavedPlaybackSession,
} = usePlaybackSessionRuntime({
  playbackTime,
  player,
  selectedTrack,
});

appRustPlaybackRuntime = useAppRustPlaybackRuntime({
  currentPlaybackTrack,
  isAudioPlaying,
  onlineActivePluginTrack,
  onlineActiveTrack,
  onlineActiveTrackKey,
  onlinePlaybackSource,
  playbackTime,
  rustPlaybackQueue,
  selectedTrack,
  player,
  clearPreparingPlaybackState,
  findPluginTrackForQueueTrack,
  getOnlineTrackKey,
  loadLocalTrackLyricsInBackground,
  loadPlaybackTrackLyricsInBackground,
  showToast: showOnlineToast,
  syncLyricsViewStateForTrack,
  crossfadeDurationMs: RUST_CROSSFADE_DURATION_MS,
});

const { rustQueueSnapshotController } = appRustPlaybackRuntime;

const {
  playActiveTrack,
  seekToLyric,
} = useActivePlaybackSeekActions({
  activeTrack,
  rustPlaybackQueue,
  seekRequestId,
  seekTime,
  visibleTracks,
  player,
  clearPreparingPlaybackState,
  showToast: showOnlineToast,
  startRustPlaybackQueue,
});

const {
  handleTrayMenuAction,
  startDesktopLyricsActionListener,
  startDownloadEventListener,
  startRustQueueEventListener,
} = useExternalPlaybackEventBridge({
  loadDownloadItems,
  downloads:builtinUI.downloads,
  downloadsService:builtinUI.downloadsService,
  broadcastCurrentDesktopLyricsState,
  handleDownloadQueueEvent,
  handleRustQueueSnapshot,
  openSettingsView,
});



useAppBootstrap({
  applicationContext:builtinUI.applicationContextService,
  libraryService:builtinUI.libraryService,
  playbackService:builtinUI.playbackService,
  isAppReady,
  builtinUIReady:builtinUI.ready,
  applicationGeneration:builtinUI.sessionGeneration,
  connectionStatus:builtinUI.connectionStatus,
  loadDownloadItems,
  loadLibraryPanelWidth: builtinUI.loadLibraryPanelWidth,
  player,
  restoreRustPlaybackQueue,
  restoreSavedPlaybackSession,
  rustPlaybackQueue,
  startDesktopLyricsActionListener,
  startDownloadEventListener,
  startRustQueueEventListener,
});

const {
  addScanFolder,
  cancelScanFolders,
  chooseFolder,
  confirmScanFolders,
  openScanDialog,
  removeScanFolder,
} = useScanFolders({
  onPlaybackSnapshot: handleRustQueueSnapshot,
  dialogs: builtinUI.scanDialog,
  library:builtinUI.library,
  libraryService:builtinUI.libraryService,
  activeFolderPath,
  player,
});



const { handleAppCloseRequest } = useTrayIntegration({
  context: builtinUI.applicationContext,
  startupFailed: () => builtinUI.failed.value,
  layout: builtinUI.layout,
  handleTrayMenuAction,
  player,
});

const appMenuSurfaceProps = computed<AppSidebarOutletProps>(() => ({
  activeCollection: activeCollection.value,
  activeLibraryFilter: activeLibraryFilter.value,
  activePlaylistId: activePlaylistId.value,
  activeView: activeView.value,
  collapsed: isSidebarCollapsed.value,
  hasMusicSourcePlugin: hasMusicSourcePlugin.value,
  isLibraryPanelMode: isLibraryPanelMode.value,
  playlists: player.playlists ?? [],
  showDownloads: shouldShowDownloadsMenu.value,
}));

const appMenuSurfaceListeners: AppSidebarOutletListeners = {
  onCreatePlaylist: openCreatePlaylistDialog,
  onOpenArtists: openArtistsView,
  onOpenDiscover: openDiscoverMusicView,
  onOpenDownloads: openDownloadsView,
  onOpenFavorites: openFavoritesView,
  onOpenLibrary: returnToLocalLibrary,
  onOpenPlaylist: openPlaylistView,
  onOpenPlaylistMenu: openPlaylistContextMenu,
  onOpenPlugins: openPluginsView,
  onOpenRecentAdded: openRecentAdded,
  onOpenRecentPlayed: openRecentPlayed,
  onOpenSettings: openSettingsView,
  onOpenTheme: openThemeView,
  onToggleCollapsed: () => {
    isSidebarCollapsed.value = !isSidebarCollapsed.value;
  },
};

const { appMainContentListeners, appMainContentProps } = useAppMainContentSurfaceBindings({
  player,
  state: {
    sourcesEnabled,
    activeArtistName,
    activeCollection,
    activeFolderPath,
    activeLibraryFilter,
    activePlaylistId,
    activeTrack,
    activeView,
    artistGroups,
    downloadedTrackKeys,
    isAudioPlaying,
    isLibraryPanelMode,
    isLibraryVisible,
    isOnlineSearchOpen,
    isPreparingActiveTrack,
    isSidebarCollapsed,
    libraryMeta,
    libraryTitle,
    localFolderTrackCount,
    localFolders,
    onlineActiveTrackKey,
    onlinePreparingTrackKey,
    pendingDownloadTrackKeys,
    recentAddedTrackCount,
    shouldShowDownloadsMenu,
    shouldShowLibraryResizeHandle,
    visibleTracks,
  },
  actions: {
    addDownloadedTrackToPlaylist,
    changePlaylistCover: chooseExistingPlaylistCover,
    chooseFolder,
    clearDownloadedItemRecord,
    deleteDownloadedItem,
    downloadTrack,
    handleOnlineSearchStarted,
    openArtistFromTrack,
    openArtistsView,
    openCreatePlaylistDialog,
    openDiscoverMusicView,
    openDownloadedItemFolder,
    openDownloadsView,
    openFavoritesView,
    openLocalFolderFromPanel,
    openOnlineTrackContextMenu,
    openPlaylistContextMenu,
    openPlaylistView,
    openPluginsView,
    openRecentAdded,
    openRecentAddedFromPanel,
    openRecentPlayedFromPanel,
    openRecentPlayed,
    openScanDialog,
    openSettingsView,
    openThemeView,
    openTrackContextMenu,
    pauseDownloadItem,
    playDownloadedTrack,
    playFavoriteTracks,
    playOnlineTrack,
    playTrack,
    queueDownloadedTrackNext,
    resumeDownloadItem,
    retryDownloadItem,
    returnToLocalLibrary,
    selectArtist,
    selectTrack,
    showOnlineToast,
    toggleFavoriteForTrack,
  },
});

const openSelectedLyrics = toggleLyricsView;

const {
  lyricsViewListeners,
  lyricsViewProps,
  playerDockListeners,
  playerDockProps,
} = useAppPlayerSurfaceBindings({
  player,
  state: {
    activeLyricsViewStatus,
    activeTrack,
    currentPlaybackSource,
    isActiveOnlineTrackDownloaded,
    isActiveOnlineTrackDownloading,
    isActiveTrackFavorite,
    isAudioPlaying,
    isLyricsDockManuallyHidden,
    isLyricsOpen,
    isPreparingActiveTrack,
    lyricsError: computed(() => lyricsViewState.value.error),
    onlinePlaybackQuality,
    onlinePlaybackQualityOptions,
    playbackLyricFormat,
    playbackLyricFormats,
    playbackLyricMetadata,
    playbackTime,
    restorePlaybackRequestId,
    restorePlaybackTime,
    seekRequestId,
    seekTime,
    shouldShowActiveTrackDownload,
    shouldShowLyricFormat,
    shouldShowOnlineQuality,
    togglePlaybackRequestId,
  },
  actions: {
    changeLyricFormat,
    changeOnlinePlaybackQuality,
    clearActiveTrackLyrics,
    closeLyricsView,
    downloadActiveOnlineTrack,
    handlePlaybackFailure,
    hideLyricsDock,
    openDesktopLyrics,
    openSettingsView,
    toggleDesktopLyrics,
    playActiveTrack,
    playNextTrack,
    playPreviousTrack,
    seekToLyric,
    showLyricsDock,
    showOnlineToast,
    toggleFavoriteTrack,
    requestPlaybackToggle,
    toggleLyricsView: openSelectedLyrics,
    togglePlaybackMode,
    updateActiveTrackLyrics,
    updatePlaybackRunningState,
    updatePlaybackTime,
  },
  handleSeamlessAdvance: rustQueueSnapshotController.handleSeamlessAdvance,
});

usePlaybackQueueBridge(builtinUI.playbackQueue, () => ({
  activeTrack: activeTrack.value, queueTracks: rustPlaybackQueue.value, isPlaying: isAudioPlaying.value,
  isPreparingActiveTrack: isPreparingActiveTrack.value, locale: player.settings.locale,
  showTrackCovers: player.settings.showTrackCovers, showTrackNumbers: player.settings.showTrackNumbers,
}), playQueueTrack);

const lyricsViewPropsWithPlayerDock = computed(() => ({
  ...lyricsViewProps.value,
  playerDockController: appPlayerSurfaceRef.value?.getController() ?? null,
}));

const { appDialogsListeners, appDialogsProps } = useAppDialogsBindings({
  props: {
    locale: () => player.settings.locale,
    playlists: () => player.playlists,
    tracksForPlaylist: () => tracksForPlaylist,
  },
  listeners: {
    onAddScanFolder: addScanFolder,
    onAddTrackToPlaylist: addTrackToPlaylist,
    onCancelScanFolders: cancelScanFolders,
    onChooseTrackCoverImage: chooseTrackCoverImage,
    onChoosePlaylistCover: choosePlaylistCover,
    onConfirmCreatePlaylist: confirmCreatePlaylist,
    onConfirmScanFolders: confirmScanFolders,
    onRemoveScanFolder: removeScanFolder,
    onSaveTrackMetadata: saveTrackMetadata,
    onSaveCoverCrop: saveCoverCrop,
    onSavePlaylistCoverCrop: savePlaylistCoverCrop,
  } satisfies AppDialogsHostListeners,
});

const contextMenuBindings: AppContextMenuBindings = {
  playlist: {
    locale: () => player.settings.locale,
    listeners: {
      onRename: startRenamePlaylist,
      onDelete: deletePlaylist,
    } satisfies PlaylistContextMenuListeners,
  },
  track: {
    activePlaylistId: () => activePlaylistId.value,
    canChangeCover: () => canChangeTrackCover.value,
    canEditMetadata: () => canEditTrackMetadata.value,
    canRefreshDuration: () => canRefreshTrackDuration.value,
    isDownloaded: (menu) => isTrackDownloaded(menu.track),
    isFavorite: (menu) => player.isFavorite(menu.track),
    locale: () => player.settings.locale,
    listeners: {
      onQueueNext: queueTrackNextFromContext,
      onQueueLast: queueTrackLast,
      onAddToFavorite: addTrackToFavorites,
      onAddToPlaylist: openAddToPlaylistDialog,
      onDownloadTrack: downloadTrack,
      onEditMetadata: openTrackMetadataDialog,
      onChangeCover: changeTrackCover,
      onRefreshDuration: refreshLocalTrackDuration,
      onRemoveFromPlaylist: removeTrackFromActivePlaylist,
      onOpenFolder: openTrackFolder,
    } satisfies TrackContextMenuListeners,
  },
};

const isBuiltinUIReady = builtinUI.ready;
const hasBuiltinUIFailed = builtinUI.failed;
const AppShellLayout = builtinUI.shell;
const AppShellIdentity = builtinUI.shellIdentity;
const AppMainContent = builtinUI.contentSurface;
const monoConnection = builtinUI.connectionStatus;
const connectionRecovering = computed(() => {
  const current = monoConnection.value;
  if (!current || hasBuiltinUIFailed.value) return false;
  return current.state === 'reconnecting'
    || current.state === 'connected' && current.generation !== undefined && current.generation > 1 && (builtinUI.sessionGeneration.value !== current.generation || !isAppReady.value);
});
const connectionRecoveryMessage = computed(() => monoConnection.value?.state === 'connected' ? '正在恢复 Mono 页面和业务状态…' : monoConnection.value?.message ?? '正在连接 Mono 服务…');
function retryMonoConnection() { hostClient.reconnect?.(); }
</script>

<template>
  <div v-if="connectionRecovering" class="mono-connection-shield">
    <div class="mono-connection-banner" role="status" aria-live="polite">
      <span>{{ connectionRecoveryMessage }}</span>
      <button v-if="monoConnection?.state === 'reconnecting'" type="button" @click="retryMonoConnection">立即重试</button>
    </div>
  </div>
  <WindowControls
    v-if="!isAppReady || !isBuiltinUIReady || hasBuiltinUIFailed"
    class="startup-window-controls"
    @request-close="handleAppCloseRequest"
  />
  <PluginUIRecovery v-if="hasBuiltinUIFailed" />
  <PluginStartupOutlet v-else-if="!isAppReady || !isBuiltinUIReady" />
  <PluginSurfaceBoundary :reset-key="AppShellIdentity">
    <template #fallback>
      <PluginUIRecovery />
      <WindowControls class="startup-window-controls" @request-close="handleAppCloseRequest" />
    </template>
  <component
    :is="AppShellLayout"
    :key="AppShellIdentity[1]"
    v-if="isBuiltinUIReady"
    :ready="isAppReady"
    :has-theme-background="hasThemeBackground"
    :lyrics-desktop-transparent="isLyricsDesktopTransparent"
    :lyrics-open="isLyricsOpen"
    :lyrics-transitioning="isLyricsTransitioning"
    @close-context-menus="closeContextMenus"
    @request-close="handleAppCloseRequest"
  >
    <template #overlays>

      <template v-if="isAppReady">
        <SlotOutlet name="settings.page" />
        <SlotOutlet name="shell.overlay" :slot-props="{
          dialogs: { props: appDialogsProps, listeners: appDialogsListeners },
          menus: contextMenuBindings,
        }" />

        <SlotOutlet name="lyrics.page"
          :slot-props="{ ...lyricsViewPropsWithPlayerDock, ...lyricsViewListeners }"
        />


      </template>
    </template>

    <template v-if="isAppReady" #menu>
      <SlotOutlet name="shell.navigation"
        :slot-props="{ listeners: appMenuSurfaceListeners, props: appMenuSurfaceProps }"
      />
    </template>

    <template v-if="isAppReady" #content>
      <PluginSurfaceBoundary :reset-key="AppMainContent" :available="!!AppMainContent">
      <SlotOutlet name="shell.content"
        :slot-props="{ ...appMainContentProps, ...appMainContentListeners }"
      />
      </PluginSurfaceBoundary>
    </template>

    <template v-if="isAppReady" #dock>
      <SlotOutlet name="player.bar"
        :view-ref="bindPlayerSurface"
        :slot-props="{ listeners: playerDockListeners, props: playerDockProps }"
      />
    </template>
  </component>
  </PluginSurfaceBoundary>
</template>

<style scoped>
.startup-window-controls {
  position: fixed;
  top: 0;
  right: 0;
  z-index: 10001;
}
.mono-connection-banner {
  position: fixed;
  top: 10px;
  left: 50%;
  z-index: 10002;
  display: flex;
  align-items: center;
  gap: 12px;
  transform: translateX(-50%);
  padding: 8px 12px;
  color: var(--smw-text-primary, #1d1d1f);
  background: var(--smw-bg-panel, #fff);
  border: 1px solid var(--smw-border, #d8e2ed);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 12%);
  font-size: 13px;
}
.mono-connection-shield {
  position: fixed;
  inset: 0;
  z-index: 10002;
  background: transparent;
}
.mono-connection-banner button {
  padding: 4px 8px;
  color: inherit;
  background: transparent;
  border: 1px solid var(--smw-border, #d8e2ed);
  border-radius: 6px;
  cursor: pointer;
}
</style>
