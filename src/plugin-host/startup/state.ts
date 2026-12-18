import type { InjectionKey, Ref } from 'vue';

export const lyricsPageStartupReady: InjectionKey<Readonly<Ref<boolean>>> = Symbol('lyricsPageStartupReady');

export interface StartupSnapshot {
  stage: string;
  elapsedMs: number;
  revision: number;
  ready: boolean;
}

export function createStartupState() {
  let snapshot: StartupSnapshot = { stage: 'initializing', elapsedMs: 0, revision: 0, ready: false };
  const listeners = new Set<(snapshot: StartupSnapshot) => void>();
  return {
    getSnapshot: () => ({ ...snapshot }),
    record(stage: string, elapsedMs: number) {
      if (snapshot.ready || !Number.isFinite(elapsedMs) || elapsedMs < snapshot.elapsedMs) return;
      snapshot = { stage, elapsedMs, revision: snapshot.revision + 1, ready: stage === 'shell-ready' };
      for (const listener of listeners) {
        try { listener({ ...snapshot }); } catch { console.warn('Startup observer failed'); }
      }
    },
    subscribe(listener: (snapshot: StartupSnapshot) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const startupState = createStartupState();

export function recordStartupStage(stage: string) {
  startupState.record(stage, performance.now());
}
