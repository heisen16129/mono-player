import type { RemoteContext } from '../plugins/remote-client/service';
import { onMounted, watch, type Ref } from 'vue';
import type { usePlayerStore } from '../stores/player';
import { getErrorMessage } from '../utils/error';
import { recordStartupStage } from '../plugin-host/startup/state';
import type {LibraryService} from '../plugins/library/types';
import type { PlaybackService } from '../plugins/playback/types';
import type { HostConnectionStatus } from '../platform/host/types';

type PlayerStore = ReturnType<typeof usePlayerStore>;

interface UseAppBootstrapOptions {
  applicationContext:()=>Promise<RemoteContext>;
  libraryService:() => Promise<LibraryService>;
  playbackService:() => Promise<PlaybackService>;
  isAppReady: Ref<boolean>;
  builtinUIReady: Readonly<Ref<boolean>>;
  applicationGeneration: Readonly<Ref<number>>;
  connectionStatus: Readonly<Ref<HostConnectionStatus | undefined>>;
  loadLibraryPanelWidth: () => Promise<void>;
  player: PlayerStore;
}

export function useAppBootstrap({
  applicationContext,
  libraryService,
  playbackService,
  isAppReady,
  builtinUIReady,
  applicationGeneration,
  connectionStatus,
  loadLibraryPanelWidth,
  player,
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
    recordStartupStage('bootstrap-start');
    try {
      const context = await applicationContext();
      player.setApplicationContext(context);
      const [failedSettings] = await Promise.all([
        context.get('mono.settings-loading')?.loadStartup(),
        player.loadStartupTheme(),
      ]);
      recordStartupStage('preferences-ready');
      await loadLibraryPanelWidth();
      const [library,playback]=await Promise.all([libraryService(),playbackService()]);
      player.setLibraryService(library);
      player.setPlaybackService(playback);
      await playback.initializeStartup();
      recordStartupStage('library-ready');
      recordStartupStage('queue-ready');
      await player.prepareStartupView();
      if (failedSettings?.length) player.error = `部分设置读取失败：${failedSettings.join('、')}。打开对应设置面板可重试。`;
      recordStartupStage('shell-ready');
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
