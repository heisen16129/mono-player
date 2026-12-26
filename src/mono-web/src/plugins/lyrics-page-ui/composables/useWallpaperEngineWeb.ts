import { isTauri } from '@tauri-apps/api/core';
import { onScopeDispose, shallowRef, watch } from 'vue';
import { usePluginContext } from '../../remote-client/vue';

export type WallpaperWebSession = { sessionId: string; url: string };
type Selection = { projectId: string; manualRoot: string | null };

export function useWallpaperEngineWeb(selection: () => Selection | null) {
  const ctx = usePluginContext();
  const current = shallowRef<WallpaperWebSession | null>(null);
  const phase = shallowRef<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const api = () => ctx.remote['mono.wallpaper-engine-host-service'];
  const retire = (sessionId: string) => api().stopWallpaperEngineWebBackground({ sessionId }, { timeoutMs: 5000 });
  let sequence = 0;
  let pending: Promise<void> = Promise.resolve();

  function reset() {
    const id = current.value?.sessionId;
    current.value = null;
    if (id) pending = pending.then(async () => { await retire(id); }).catch(() => {});
  }

  watch([() => selection()?.projectId, () => selection()?.manualRoot], ([projectId, manualRoot]) => {
    const generation = ++sequence;
    reset();
    phase.value = projectId ? 'loading' : 'idle';
    if (!projectId) return;
    if (!isTauri()) { phase.value = 'failed'; return; }
    pending = pending.then(async () => {
      if (generation !== sequence) return;
      const method = api()?.startWallpaperEngineWebBackground;
      if (typeof method !== 'function') { phase.value = 'failed'; return; }
      const session = await method<WallpaperWebSession>({ projectId, manualRoot: manualRoot ?? null }, { timeoutMs: 20000 });
      if (generation !== sequence) {
        await retire(session.sessionId);
        return;
      }
      current.value = session;
    }).catch(error => {
      if (generation !== sequence) return;
      phase.value = 'failed';
      console.warn('[Wallpaper Engine] Web background unavailable', error);
    });
  }, { immediate: true, flush: 'sync' });

  onScopeDispose(() => { sequence++; reset(); });
  return {
    current, phase,
    ready() { if (current.value && phase.value === 'loading') phase.value = 'ready'; },
    fail() {
      if (phase.value !== 'loading') return;
      sequence++;
      phase.value = 'failed';
      reset();
    },
  };
}
