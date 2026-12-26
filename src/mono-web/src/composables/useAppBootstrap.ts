import { ref, watch, type Ref } from 'vue';
import type { RemoteContext } from '../plugins/remote-client/service';
import type { usePlayerStore } from '../stores/player';
import type { LibraryService } from '../plugins/library/types';
import type { PlaybackService } from '../plugins/playback/types';
import { getErrorMessage } from '../utils/error';
import { recordStartupStage } from '../plugin-host/startup/state';

interface UseAppBootstrapOptions {
  applicationContext: Readonly<Ref<RemoteContext | undefined>>;
  library: Readonly<Ref<LibraryService | undefined>>;
  playback: Readonly<Ref<PlaybackService | undefined>>;
  isAppReady: Ref<boolean>;
  builtinUIReady: Readonly<Ref<boolean>>;
  loadLibraryPanelWidth: () => Promise<void>;
  player: ReturnType<typeof usePlayerStore>;
}

export function useAppBootstrap({
  applicationContext,
  library,
  playback,
  isAppReady,
  builtinUIReady,
  loadLibraryPanelWidth,
  player,
}: UseAppBootstrapOptions) {
  const startupThemeReady = ref(false);
  // The same native connection can supply a new set of UI services after a
  // hot reload. Wait for those bindings, not for a new connection generation.
  watch([applicationContext, library, playback, builtinUIReady],
    ([context, currentLibrary, currentPlayback, ready], _, cleanup) => {
      isAppReady.value = false;
      if (!ready || !context || !currentLibrary || !currentPlayback) return;
      let active = true;
      cleanup(() => { active = false; });
      const isCurrent = () => active && builtinUIReady.value
        && context === applicationContext.value && currentLibrary === library.value && currentPlayback === playback.value;

      void (async () => {
        recordStartupStage('bootstrap-start');
        try {
          const [, failedSettings] = await Promise.all([
            player.loadStartupTheme(isCurrent).finally(() => {
              if (isCurrent()) startupThemeReady.value = true;
            }),
            context.get('mono.settings-loading')?.loadStartup(),
          ]);
          if (!isCurrent()) return;
          recordStartupStage('preferences-ready');
          await loadLibraryPanelWidth();
          if (!isCurrent()) return;
          await currentPlayback.initializeStartup();
          if (!isCurrent()) return;
          recordStartupStage('library-ready');
          recordStartupStage('queue-ready');
          if (failedSettings?.length) player.error = `部分设置读取失败（${failedSettings.join('、')}），请打开对应设置重试。`;
          recordStartupStage('shell-ready');
          // Statistics and artwork are supplementary; an unavailable cover must not delay the shell.
          void player.prepareStartupView().catch(error => {
            if (isCurrent()) console.warn('Startup artwork or library statistics unavailable', error);
          });
        } catch (error) {
          if (isCurrent()) player.error = getErrorMessage(error);
        } finally {
          if (isCurrent()) isAppReady.value = true;
        }
      })();
    }, { immediate: true });
  return { startupThemeReady };
}
