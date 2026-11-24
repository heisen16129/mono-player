import type { RemoteContext } from '../plugins/remote-client/service';
import { onMounted, watch, type Ref } from 'vue';
import type { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import { getErrorMessage } from '../utils/error';
import { traceStartup } from '../services/startup';
import type {CoreLibrary} from '../../packages/plugin-contracts/src/library';
import type {CorePlayback} from '../../packages/plugin-contracts/src/playback';
import type { HostConnectionStatus } from '../platform/host/types';

type PlayerStore = ReturnType<typeof usePlayerStore>;

interface RestoredPlaybackSession {
  currentTime: number;
  track: Track;
}

interface UseAppBootstrapOptions {
  applicationContext:()=>Promise<RemoteContext>;
  libraryService:() => Promise<CoreLibrary>;
  playbackService:() => Promise<CorePlayback>;
  isAppReady: Ref<boolean>;
  builtinUIReady: Readonly<Ref<boolean>>;
  applicationGeneration: Readonly<Ref<number>>;
  connectionStatus: Readonly<Ref<HostConnectionStatus | undefined>>;
  loadDownloadItems: () => Promise<void>;
  loadLibraryPanelWidth: () => Promise<void>;
  player: PlayerStore;
  restoreRustPlaybackQueue: (track: Track, currentTime: number) => Promise<void>;
  restoreSavedPlaybackSession: () => RestoredPlaybackSession | null;
  rustPlaybackQueue: Ref<Track[]>;
  startDesktopLyricsActionListener: () => Promise<void>;
  startDownloadEventListener: () => Promise<void>;
  startRustQueueEventListener: () => Promise<void>;
}

export function useAppBootstrap({
  applicationContext,
  libraryService,
  playbackService,
  isAppReady,
  builtinUIReady,
  applicationGeneration,
  connectionStatus,
  loadDownloadItems,
  loadLibraryPanelWidth,
  player,
  restoreRustPlaybackQueue,
  restoreSavedPlaybackSession,
  rustPlaybackQueue,
  startDesktopLyricsActionListener,
  startDownloadEventListener,
  startRustQueueEventListener,
}: UseAppBootstrapOptions) {
  let initializing = false;
  let rerunInitialization = false;
  async function initializeApp() {
    if (initializing) { rerunInitialization = true; return; }
    initializing = true;
    try {
      do {
        rerunInitialization = false;
        await initializeOnce();
      } while (rerunInitialization);
    } finally { initializing = false; }
  }
  async function initializeOnce() {
    isAppReady.value = false;
    traceStartup('bootstrap-start');
    try {
      player.setApplicationContext(await applicationContext());
      await player.hydratePersistedState();
      traceStartup('preferences-ready');
      await loadLibraryPanelWidth();
      await loadDownloadItems();
      traceStartup('downloads-ready');
      const [library,playback]=await Promise.all([libraryService(),playbackService()]);
      player.setLibraryService(library);
      player.setPlaybackService(playback);
      await startRustQueueEventListener();
      await player.hydratePlaybackSession();
      await Promise.all([player.loadLibrary(),player.reloadRecentlyPlayed(),player.reloadFavorites(),player.reloadPlaylists()]);
      traceStartup('library-ready');
      if (!player.currentTrack) {
        const restored = restoreSavedPlaybackSession();
        if (restored) {
          await restoreRustPlaybackQueue(restored.track, restored.currentTime);
        } else {
          rustPlaybackQueue.value = player.queue;
        }
      }
      traceStartup('queue-ready');
      await player.prepareStartupView();
      await startDesktopLyricsActionListener();
      await startDownloadEventListener();
      traceStartup('shell-ready');
    } finally {
      isAppReady.value = true;
    }

  }

  onMounted(() => {
    void initializeApp().catch((error) => {
      player.error = getErrorMessage(error);
      isAppReady.value = true;
    });
  });

  let generation = connectionStatus.value?.generation ?? 0;
  watch([connectionStatus, builtinUIReady, applicationGeneration], ([status, ready, appGeneration]) => {
    if (!ready || status?.state !== 'connected' || status.generation === undefined || status.generation !== appGeneration || status.generation <= generation) return;
    const initialConnection = generation === 0;
    generation = status.generation;
    if (!initialConnection) void initializeApp().catch(error => {
      player.error = getErrorMessage(error);
      isAppReady.value = true;
    });
  });

  return {
    initializeApp,
  };
}
