import { computed, onBeforeUnmount, shallowRef, watch, type ComputedRef } from 'vue';
import { getErrorMessage } from '../../../utils/error';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { usePluginContext } from '../../remote-client/vue';
import type { WallpaperEngineSceneStatus } from '../types/wallpaperEngine';
import type { LyricsBackgroundSettings } from '../../lyrics-renderers/types/background';

export const wallpaperEngineRuntime = shallowRef({
  phase: 'idle' as 'idle' | 'loading' | 'active' | 'error',
  projectId: '', sessionId: '', error: '', frameUrl: '',
});
const retryRevision = shallowRef(0);
let lastReportedError: { projectId: string; message: string } | undefined;
export function retryWallpaperEngineBackground() {
  lastReportedError = undefined;
  retryRevision.value += 1;
}

export function useWallpaperEngineBackground(
  background: ComputedRef<LyricsBackgroundSettings>,
  isLyricsOpen: ComputedRef<boolean>,
) {
  const ctx = usePluginContext();
  const { notify } = useNotifications();
  let generation = 0;
  let disposed = false;
  let healthTimer = 0;
  let transition = Promise.resolve();

  function publish(phase: typeof wallpaperEngineRuntime.value.phase, projectId = '', sessionId = '', error = '', frameUrl = '') {
    wallpaperEngineRuntime.value = {
      phase, projectId, sessionId, error,
      frameUrl: phase === 'active' ? frameUrl : '',
    };
    document.documentElement.classList.toggle('wallpaper-engine-scene-active', phase === 'active');
  }

  function reportError(projectId: string, error: unknown) {
    const message = getErrorMessage(error, 'Wallpaper Engine 背景加载失败');
    publish('error', projectId, '', message);
    if (lastReportedError?.projectId === projectId && lastReportedError.message === message) return;
    lastReportedError = { projectId, message };
    notify(message);
  }

  function pollHealth(request: number, sessionId: string, projectId: string) {
    window.clearTimeout(healthTimer);
    healthTimer = window.setTimeout(async () => {
      try {
        const status = await ctx.remote['mono.wallpaper-engine-host-service'].getWallpaperEngineSceneStatus<WallpaperEngineSceneStatus>({}, {timeoutMs:30000});
        if (request !== generation || disposed) return;
        if (!status.active || status.sessionId !== sessionId) throw new Error('Wallpaper Engine 背景连接已断开');
        pollHealth(request, sessionId, projectId);
      } catch (error) {
        if (request !== generation || disposed) return;
        reportError(projectId, error);
        void ctx.remote['mono.wallpaper-engine-host-service'].stopWallpaperEngineScene({sessionId}, {timeoutMs:30000}).catch(console.warn);
      }
    }, 1200);
  }

  watch(
    [isLyricsOpen, () => background.value.source, () => background.value.wallpaperProjectType,
      () => background.value.wallpaperProjectId, retryRevision],
    ([open, source, type, projectId]) => {
      const request = ++generation;
      window.clearTimeout(healthTimer);
      const selected = open && source === 'wallpaper' && type === 'scene' && !!projectId;
      publish(selected ? 'loading' : 'idle', selected ? projectId : '');
      // Cancel pending native work immediately when closing or switching.
      const stopped = ctx.remote['mono.wallpaper-engine-host-service'].stopWallpaperEngineScene({sessionId:null}, {timeoutMs:30000}).catch((error) => console.warn('[Wallpaper Engine] 停止失败', error));
      transition = transition.then(async () => {
        await stopped;
        if (disposed || request !== generation || !selected) return;
        try {
          // The project index is process-local; restore it after app restart.
          await ctx.remote['mono.wallpaper-engine-host-service'].listWallpaperEngineProjects({manualRoot:background.value.wallpaperRoot||null}, {timeoutMs:30000});
          if (disposed || request !== generation) return;
          const status = await ctx.remote['mono.wallpaper-engine-host-service'].startWallpaperEngineScene<WallpaperEngineSceneStatus>({projectId}, {timeoutMs:30000});
          if (disposed || request !== generation) {
            await ctx.remote['mono.wallpaper-engine-host-service'].stopWallpaperEngineScene({sessionId:status.sessionId}, {timeoutMs:30000});
            return;
          }
          if (!status.active) throw new Error('Wallpaper Engine 背景窗口未就绪');
          if (lastReportedError?.projectId === projectId) lastReportedError = undefined;
          publish('active', projectId, status.sessionId, '', status.frameUrl);
          pollHealth(request, status.sessionId, projectId);
        } catch (error) {
          if (disposed || request !== generation) return;
          console.error('[Wallpaper Engine] 背景启动失败', error);
          reportError(projectId, error);
        }
      });
    }, { immediate: true },
  );

  onBeforeUnmount(() => {
    disposed = true;
    generation += 1;
    window.clearTimeout(healthTimer);
    publish('idle');
    void ctx.remote['mono.wallpaper-engine-host-service'].stopWallpaperEngineScene({sessionId:null}, {timeoutMs:30000}).catch(console.warn);
  });

  return {
    sceneActive: computed(() => wallpaperEngineRuntime.value.phase === 'active'),
    frameUrl: computed(() => wallpaperEngineRuntime.value.frameUrl),
  };
}
