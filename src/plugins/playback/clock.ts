import type { CorePlayback, PlaybackBarSnapshot } from '../../../packages/plugin-contracts/src/playback';
import type { PlaybackState } from '../../../packages/plugin-contracts/src/playback-events';

export interface PlaybackClockSnapshot { readonly position: number; readonly isPlaying: boolean; readonly speed: number }
export interface PlaybackClockController {
  getSnapshot(): PlaybackClockSnapshot;
  subscribe(listener: () => void): () => void;
}
interface ClockEnvironment { now(): number; repeat(tick: () => void): () => void }
const environment: ClockEnvironment = { now: () => performance.now(), repeat(tick) { const timer = setInterval(tick, 100); return () => clearInterval(timer); } };
export function createPlaybackClock(backend: Pick<CorePlayback, 'on' | 'readState'>, clock = environment) {
  let active = true, revision = 0, baseTime = clock.now(), basePosition = 0;
  let snapshot: PlaybackClockSnapshot = Object.freeze({ position: 0, isPlaying: false, speed: 1 });
  let pending: { target: number; started: number; restored: boolean } | null = null;
  const listeners = new Set<() => void>(), stops: Array<() => void> = [];
  function publish(position: number, isPlaying = snapshot.isPlaying, speed = snapshot.speed) {
    if (!active) return;
    basePosition = Math.max(0, position); baseTime = clock.now();
    snapshot = Object.freeze({ position: basePosition, isPlaying, speed }); revision++;
    for (const listener of [...listeners]) listener();
  }
  function position() { return basePosition + (snapshot.isPlaying ? (clock.now() - baseTime) / 1000 * snapshot.speed : 0); }
  function receive(state: PlaybackState) {
    if (pending) {
      if (pending.restored && !state.currentPath) { publish(pending.target, false, state.speed); return; }
      if (Math.abs(state.position - pending.target) <= 0.75) pending = null;
      else if (clock.now() - pending.started < 1800) { publish(position(), state.isPlaying, state.speed); return; }
      else pending = null;
    }
    publish(state.position, state.isPlaying, state.speed);
  }
  async function initialize() {
    const add = (stop: () => void) => { if (!active) { stop(); return false; } stops.push(stop); return true; };
    if (!add(await backend.on('state', receive))) return;
    if (!add(await backend.on('advanced', event => { pending = snapshot.isPlaying ? null : { target: event.position, started: clock.now(), restored: true }; publish(event.position); }))) return;
    if (!add(await backend.on('ended', () => { pending = null; publish(position(), false); }))) return;
    if (!add(await backend.on('queue', queue => { if (!queue.currentSource) { pending = null; publish(0, false); } }))) return;
  }
  async function refresh() {
    const before = revision, state = await backend.readState();
    if (!active || before !== revision) return;
    receive(state);
  }
  const stopTimer = clock.repeat(() => {
    if (!active || !snapshot.isPlaying) return;
    const next = position();
    // Keep the backend anchor fixed so ticks never accumulate rounding drift.
    snapshot = Object.freeze({ ...snapshot, position: next });
    for (const listener of [...listeners]) listener();
  });
  return {
    controller: { getSnapshot: () => snapshot, subscribe(listener: () => void) {
      if (!active) throw new Error('Playback clock has stopped'); listeners.add(listener); return () => { listeners.delete(listener); };
    } } satisfies PlaybackClockController,
    initialize, refresh, getRevision: () => revision,
    restore(snapshot: PlaybackBarSnapshot) {
      const position = snapshot.current?.position ?? 0;
      pending = snapshot.state === 'ready' ? { target: position, started: clock.now(), restored: true } : null;
      publish(position, (snapshot.state === 'playing' || snapshot.state === 'buffering') && snapshot.audio.isPlaying, snapshot.audio.speed);
    },
    setPosition(value: number, restored = false) { if (!active) return; pending = { target: Math.max(0, value), started: clock.now(), restored }; publish(value); },
    setPlaying(value: boolean) { publish(position(), value); },
    stop() { pending = null; publish(0, false); },
    dispose() { active = false; stopTimer(); for (const stop of stops.splice(0)) stop(); listeners.clear(); },
  };
}
