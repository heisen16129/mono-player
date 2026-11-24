import type { SleepTimerAction, SleepTimerSnapshot, SleepTimerViewSnapshot, SleepTimerService } from '../../../packages/plugin-contracts/src/sleep-timer';
import type { TimerDisposer } from '../../../packages/plugin-contracts/src/timer';

export interface SleepTimerPlatform {
  get(): Promise<SleepTimerSnapshot>;
  listen(changed: (snapshot: SleepTimerSnapshot) => void): Promise<() => void>;
  start(minutes: number, action: SleepTimerAction): Promise<SleepTimerSnapshot>;
  clear(): Promise<SleepTimerSnapshot>;
  pause(): Promise<SleepTimerSnapshot>;
  resume(): Promise<SleepTimerSnapshot>;
  settings(): { minutes: number; action: SleepTimerAction };
  saveMinutes(minutes: number): void;
  saveAction(action: SleepTimerAction): void;
  report(error: unknown): void;
}
export function createSleepTimerService(platform: SleepTimerPlatform, clock: { now(): number; interval(callback: () => void, delay: number): TimerDisposer }): SleepTimerService & { initialize(): Promise<void>; dispose(): void } {
  let state: SleepTimerViewSnapshot = Object.freeze({ timer: Object.freeze({ action: 'stop', endsAtMs: null, isActive: false, isPaused: false, remainingSeconds: 0, totalSeconds: 0 }),
    hours: 0, minutes: 30, action: 'stop', dialogOpen: false, statusOpen: false, busy: false });
  let active = true, revision = 0;
  let stopListener: (() => void) | undefined, stopTicker: TimerDisposer | undefined;
  const listeners = new Set<() => void>();
  function publish(patch: Partial<SleepTimerViewSnapshot>) {
    if (!active) return;
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) listener();
  }
  function apply(timer: SleepTimerSnapshot) {
    if (!active) return;
    revision++;
    if (timer.isActive && !timer.isPaused && timer.endsAtMs !== null) timer = { ...timer, remainingSeconds: Math.max(0, Math.ceil((timer.endsAtMs - clock.now()) / 1000)) };
    publish({ timer: Object.freeze({ ...timer }) });
    if (!timer.isActive || timer.isPaused || !timer.remainingSeconds) { stopTicker?.(); stopTicker = undefined; }
    else if (!stopTicker) stopTicker = clock.interval(() => {
      const endsAt = state.timer.endsAtMs;
      if (!active || endsAt === null || state.timer.isPaused) return;
      const remainingSeconds = Math.max(0, Math.ceil((endsAt - clock.now()) / 1000));
      if (remainingSeconds !== state.timer.remainingSeconds) publish({ timer: Object.freeze({ ...state.timer, remainingSeconds }) });
      if (!remainingSeconds) { stopTicker?.(); stopTicker = undefined; }
    }, 1000);
  }
  async function command(run: () => Promise<SleepTimerSnapshot>, close = false) {
    if (!active || state.busy) return;
    const requested = ++revision; publish({ busy: true });
    try {
      const timer = await run();
      if (!active) return;
      if (revision === requested) apply(timer);
      if (close) publish({ dialogOpen: false, statusOpen: false });
    } catch (error) { if (active) platform.report(error); }
    finally { if (active) publish({ busy: false }); }
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) { if (!active) throw new Error('Sleep timer service has stopped'); listeners.add(listener); return () => { listeners.delete(listener); }; },
    toggle() {
      if (!active || state.busy) return;
      if (state.timer.isActive || state.timer.isPaused) { publish({ statusOpen: !state.statusOpen }); return; }
      const settings = platform.settings(), minutes = Math.min(999, Math.max(1, Math.round(settings.minutes) || 30));
      publish({ dialogOpen: true, hours: Math.floor(minutes / 60), minutes: minutes % 60, action: settings.action });
    },
    closeDialog() { publish({ dialogOpen: false }); },
    closeStatus() { publish({ statusOpen: false }); },
    setHours(hours) { if (!state.busy) publish({ hours }); },
    setMinutes(minutes) { if (!state.busy) publish({ minutes }); },
    setPreset(minutes) { if (!state.busy) publish({ hours: Math.floor(minutes / 60), minutes: minutes % 60 }); },
    setAction(action) { if (active && !state.busy) { platform.saveAction(action); publish({ action }); } },
    start() {
      if (!active || state.busy) return Promise.resolve();
      const hours = Math.min(99, Math.max(0, Math.round(Number(state.hours) || 0))), part = Math.min(59, Math.max(0, Math.round(Number(state.minutes) || 0)));
      const minutes = Math.min(999, Math.max(1, hours * 60 + part)), action = state.action;
      publish({ hours: Math.floor(minutes / 60), minutes: minutes % 60 });
      return command(() => { platform.saveMinutes(minutes); return platform.start(minutes, action); }, true);
    },
    clear: () => command(() => platform.clear(), true),
    pause: () => command(() => platform.pause()),
    resume: () => command(() => platform.resume()),
    async initialize() {
      if (!active) return;
      const initial = revision;
      try {
        const stop = await platform.listen(apply);
        if (!active) stop(); else stopListener = stop;
        if (!active) return;
        const snapshot = await platform.get(); if (!active) return;
        if (revision === initial) apply(snapshot);
      } catch (error) { if (active) platform.report(error); }
    },
    dispose() {
      if (!active) return;
      active = false; stopTicker?.(); stopTicker = undefined; stopListener?.(); stopListener = undefined; listeners.clear();
    },
  };
}
