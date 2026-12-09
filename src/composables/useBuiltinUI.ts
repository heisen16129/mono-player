import type { FavoriteService } from '../plugins/favorite-service/types';
import type { PlaylistService } from '../plugins/playlist/service/types';
import type { RemoteContext } from '../plugins/remote-client/service';
import type {} from '../plugins/ui-layout';
import { resolveRootContentSurface } from './rootContentSurface';
import type { TrackInfoService } from '../plugins/track-info/types';
import { TRACK_INFO_SERVICE } from '../plugin-host/ui/context';
import type {PlaybackQueueService} from '../../packages/plugin-contracts/src/playback-queue';
import type {SourcesService} from '../plugins/sources/types';
import type {DownloadService} from '../plugins/downloads-ui/service/types';
import type { LibraryService } from '../plugins/library/types';
import { computed, nextTick, onMounted, onScopeDispose, provide, shallowRef } from 'vue';
import { createApplicationSession, subscribeApplicationCode } from '../plugin-host/ui/session';
import { readBuiltinProfile } from '../plugin-host/boot/profileAccess';
import { NOTIFICATIONS_SERVICE, LAYOUT_SERVICE, LIBRARY_PANEL_SERVICE, LYRICS_PARSER, DOWNLOADS_SERVICE, SOURCES_SERVICE } from '../plugin-host/ui/context';
import { builtinPluginHost, bootstrapApplication } from '../plugin-host/loader/builtinHost';
import { hostClient } from '../platform/host';
import type { LocalLyricsSource, LyricsParser } from '../../packages/plugin-contracts/src/lyrics';
import type { PlaybackService } from '../plugins/playback/types';
import type { UIRenderer } from '../plugins/ui-slots/renderer';
import type { LayoutService, LibraryPanelService } from '../../packages/plugin-contracts/src/ui-layout';
import type { SlotRegistry } from '../../packages/plugin-contracts/src/ui-slots';
import type { NavigationService } from '../../packages/plugin-contracts/src/navigation';
import type { NotificationsService } from '../../packages/plugin-contracts/src/notifications';
import type { PlaybackBarPresentation } from '../../packages/plugin-contracts/src/playback-bar';
import type { AppContextMenusService } from '../types/appContextMenus';
import type { AppTrackDialogsService } from '../types/appDialogs';
import type { ScanDialogService } from '../../packages/plugin-contracts/src/scan-dialog';
import type { LyricsPresentation } from '../../packages/plugin-contracts/src/lyrics-presentation';
import type { AppDiscoverSearchService } from '../plugins/discover-ui/types/onlineSearch';

export function useBuiltinUI() {
  const applicationContext=shallowRef<RemoteContext>();
  const trackInfo = shallowRef<TrackInfoService>();
  provide(TRACK_INFO_SERVICE, trackInfo);
  const renderer = shallowRef<UIRenderer>();
  const layout = shallowRef<LayoutService>();
  const navigation = shallowRef<NavigationService>();
  const notifications = shallowRef<NotificationsService>();
  const playbackBar = shallowRef<PlaybackBarPresentation>();
  const playbackQueue = shallowRef<PlaybackQueueService>();
  const contextMenus = shallowRef<AppContextMenusService>();
  const trackDialogs = shallowRef<AppTrackDialogsService>();
  const scanDialog = shallowRef<ScanDialogService>();
  const lyricsPresentation = shallowRef<LyricsPresentation>();
  const discoverSearch = shallowRef<AppDiscoverSearchService>();
  const libraryPanel = shallowRef<LibraryPanelService>();
  const slots = shallowRef<SlotRegistry>();
  const slotRevision = shallowRef(0);
  const settled = shallowRef(false);
  const activationFailed = shallowRef(false);
  const connectionStatus = shallowRef(hostClient.connectionStatus);
  const sessionGeneration = shallowRef(0);
  const hotReloading = shallowRef(false);
  const ready = computed(() => {
    void slotRevision.value;
    return Boolean(renderer.value && slots.value?.has('root') && slots.value.resolveRoot().length);
  });
  const failed = computed(() => {
    const connectionFailed = connectionStatus.value && ['unavailable', 'unauthorized', 'stopped'].includes(connectionStatus.value.state);
    return !hotReloading.value && (activationFailed.value || (settled.value && !ready.value) || Boolean(connectionFailed && !ready.value));
  });
  const rootSurface = computed(() => {
    void slotRevision.value;
    return slots.value?.has('root') ? slots.value.resolveRoot()[0]?.owner.token : undefined;
  });
  const shellIdentity = computed(() => [renderer.value, rootSurface.value]);
  const shell = computed(() => renderer.value?.Root);
  const contentSurface = computed(() => {
    void slotRevision.value;
    return resolveRootContentSurface(slots.value);
  });
  const localLyricsSource = shallowRef<LocalLyricsSource>();
  const lyricsParser = shallowRef<LyricsParser>();
  const playback = shallowRef<PlaybackService>();
  const downloads=shallowRef<DownloadService>();
  const library=shallowRef<LibraryService>();
  const playlistService=shallowRef<PlaylistService>();
  const favoriteService=shallowRef<FavoriteService>();
  const sources=shallowRef<SourcesService>();
  let disposed = false;
  let stopServices:(()=>void)|undefined;
  let stopSlots:(()=>void)|undefined;
  provide(NOTIFICATIONS_SERVICE, notifications);
  provide(LAYOUT_SERVICE, layout);
  provide(LIBRARY_PANEL_SERVICE, libraryPanel);
  provide(LYRICS_PARSER, lyricsParser);
  provide(DOWNLOADS_SERVICE,downloads);
  provide(SOURCES_SERVICE,sources);
  let session: ReturnType<typeof createApplicationSession> | undefined;
  let mounted = false;
  let lastGeneration = connectionStatus.value?.generation ?? 0;
  let retirement = Promise.resolve();
  // The startup outlet creates its independent session during child setup.
  // Full UI activation begins only after that outlet has mounted.
  let reloadTask: Promise<void | { applied: true; snapshot: unknown }> | undefined;
  let codePending = false;
  function reload(reason: 'configuration' | 'code' = 'configuration'): Promise<void | { applied: true; snapshot: unknown }> {
    if (disposed || !session) return Promise.resolve();
    if (reloadTask) { if (reason === 'code') codePending = true; return reloadTask; }
    hotReloading.value = true;
    reloadTask = performReload(reason).finally(() => {
      reloadTask = undefined; hotReloading.value = false;
      if (codePending && !disposed) { codePending = false; void reload('code').catch(() => {}); }
    });
    return reloadTask;
  }
  async function performReload(reason: 'configuration' | 'code'): Promise<void | { applied: true; snapshot: unknown }> {
    const active = session;
    if (!active) return;
    try {
      await active.ready;
      if (disposed || session !== active) return;
      await readBuiltinProfile();
      if (disposed || session !== active) return;
      if (reason === 'configuration') {
        const partial = await active.reloadConfiguration?.();
        if (disposed) return;
        if (partial?.handled) return { applied: true, snapshot: partial.snapshot };
      }
      clearBindings();
      await nextTick();
      await active.dispose();
      if (!disposed) start();
    } catch (error) {
      console.warn('Application plugin reload failed', error);
      if (!disposed) activationFailed.value = !ready.value;
      throw error;
    }
  }
  function start() {
    if (disposed) return;
    activationFailed.value = false;
    const activeSession = createApplicationSession({ ...builtinPluginHost, bootstrapApplication,
      hmr: { read: async () => (await readBuiltinProfile()).snapshot, 
        reload: reason => reload(reason), subscribeCode: subscribeApplicationCode },
    });
    session = activeSession;
    void activeSession.ready.then(() => {
      if (disposed || session !== activeSession) return;
      stopServices=activeSession.observeServices(services=>{
        if(disposed || session!==activeSession)return;
        applicationContext.value=services.applicationContext;
        trackInfo.value=services.trackInfo;
        playback.value=services.playback;downloads.value=services.downloads;library.value=services.library;playlistService.value=services.playlistService;favoriteService.value=services.favoriteService;sources.value=services.sources;
        localLyricsSource.value=services.localLyricsSource;lyricsParser.value=services.lyricsParser;
        if(slots.value!==services.slots){
          stopSlots?.();slots.value=services.slots;
          stopSlots=services.slots?.subscribe(()=>{slotRevision.value++;});
        }
        sessionGeneration.value=hostClient.connectionStatus?.generation ?? lastGeneration;
        renderer.value=services.renderer;layout.value=services.layout;navigation.value=services.navigation;libraryPanel.value=services.libraryPanel;notifications.value=services.notifications;playbackBar.value=services.playbackBar;playbackQueue.value=services.playbackQueue;contextMenus.value=services.contextMenus;trackDialogs.value=services.trackDialogs;scanDialog.value=services.scanDialog;lyricsPresentation.value=services.lyricsPresentation;discoverSearch.value=services.discoverSearch;settled.value=true;
      });
    }, error => {
      console.error('Builtin UI activation failed', error);
      const detail = error as { code?: unknown; message?: unknown; cause?: unknown };
      console.error('Builtin UI activation detail:', String(detail?.code ?? ''), String(detail?.message ?? error), detail?.cause ?? '');
      if (!disposed && session === activeSession && !['connecting', 'reconnecting'].includes(connectionStatus.value?.state ?? '')) activationFailed.value = true;
      void activeSession.dispose().catch(() => console.warn('UI plugin cleanup failed'));
    });
  }
  onMounted(() => { mounted = true; start(); });
  const stopConnection = hostClient.onConnectionStatus?.(status => {
    connectionStatus.value = status;
    if (disposed) return;
    if (status.state === 'reconnecting' || status.state === 'disconnected') {
      if (session && sessionGeneration.value === 0) retireSession();
      activationFailed.value = false;
      return;
    }
    if (status.state === 'unavailable' || status.state === 'unauthorized' || status.state === 'stopped') {
      retireSession();
      activationFailed.value = false;
      return;
    }
    if (status.state !== 'connected' || status.generation === undefined || status.generation <= lastGeneration) return;
    const recovering = lastGeneration > 0;
    lastGeneration = status.generation;
    if (recovering && mounted) {
      retireSession();
      const generation = status.generation;
      void retirement.then(() => {
        if (!disposed && connectionStatus.value?.state === 'connected' && connectionStatus.value.generation === generation) start();
      });
    }
  });
  function retireSession() {
    const retiring = session;
    if (!retiring) { clearBindings(); return; }
    session = undefined;
    clearBindings();
    retirement = retirement.then(() => retiring.dispose()).catch(() => {});
  }
  function clearBindings() {
    stopServices?.();stopServices=undefined;
    stopSlots?.();stopSlots=undefined;slots.value=undefined;
    renderer.value=undefined;layout.value=undefined;navigation.value=undefined;libraryPanel.value=undefined;notifications.value=undefined;playbackBar.value=undefined;playbackQueue.value=undefined;contextMenus.value=undefined;trackDialogs.value=undefined;scanDialog.value=undefined;lyricsPresentation.value=undefined;discoverSearch.value=undefined;settled.value=false;activationFailed.value=false;
    sessionGeneration.value=0;
    localLyricsSource.value = undefined;
    applicationContext.value=undefined;
    trackInfo.value = undefined;
    lyricsParser.value = undefined;
    playback.value = undefined;
    downloads.value=undefined;
    library.value=undefined;
    playlistService.value=undefined;
    favoriteService.value=undefined;
    sources.value=undefined;
  }
  onScopeDispose(() => {
    stopConnection?.();
    disposed = true;
    clearBindings();
    const retiring = session;
    void nextTick().then(() => retiring?.dispose()).catch(() => console.warn('UI plugin cleanup failed'));
  });
  async function downloadsService() {
    const active=session;
    if(!active || disposed)throw new Error('Application services are unavailable');
    await active.ready;
    if(disposed || active!==session || !active.downloads)throw new Error('Core downloads service is unavailable');
    return active.downloads;
  }
  async function applicationContextService() {
    const active=session;
    if(!active || disposed)throw new Error('Application services are unavailable');
    await active.ready;
    if(disposed || active!==session || !active.applicationContext)throw new Error('Application plugin context is unavailable');
    return active.applicationContext;
  }
  async function libraryService() {
    const active = session;
    if (!active || disposed) throw new Error('Application services are unavailable');
    await active.ready;
    if (disposed || active!==session || !active.library) throw new Error('Core library service is unavailable');
    return active.library;
  }
  async function playbackService() {
    const active = session;
    if (!active || disposed) throw new Error('Application services are unavailable');
    await active.ready;
    if (disposed || active!==session || !active.playback) throw new Error('Core playback service is unavailable');
    return active.playback;
  }
  async function libraryPanelService() {
    const active = session;
    if (!active || disposed) throw new Error('Application services are unavailable');
    await active.ready;
    if (disposed || active!==session || !active.libraryPanel) throw new Error('Library panel service is unavailable');
    return active.libraryPanel;
  }
  const loadLibraryPanelWidth = async () => (await libraryPanelService()).loadLibraryPanelWidth();
  return { favoriteService,playlistService,applicationContext,applicationContextService,trackInfo,playbackQueue,rootSurface,shellIdentity,shell,contentSurface,discoverSearch,lyricsPresentation,scanDialog,trackDialogs,contextMenus,playbackBar,notifications,loadLibraryPanelWidth,libraryPanel,libraryPanelService,navigation,layout,sources,library,downloads, downloadsService, ready, failed, connectionStatus, sessionGeneration, localLyricsSource, libraryService, playbackService, playback };
}
