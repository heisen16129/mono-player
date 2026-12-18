import type { CorePlayback, PlaybackMode, PlaybackQueueSnapshot } from '../../../packages/plugin-contracts/src/playback';

export interface PlaybackModeController {
  getSnapshot(): PlaybackMode | null;
  subscribe(listener: () => void): () => void;
  read(): Promise<PlaybackMode>;
  set(mode: string): Promise<void>;
  toggle(): Promise<void>;
}
const modes = new Set<string>(['shuffle', 'repeat', 'fixed']);
function checked(value: string): PlaybackMode {
  if (!modes.has(value)) throw new Error(`Invalid playback mode: ${value}`);
  return value as PlaybackMode;
}
export function createPlaybackMode(backend: Pick<CorePlayback, 'readQueue'> & {
  setPlaybackMode(mode: PlaybackMode): Promise<void>;
  on(topic: 'queue', listener: (snapshot: PlaybackQueueSnapshot) => void): Promise<() => void>;
}, receiveQueue: (snapshot: PlaybackQueueSnapshot) => void) {
  let active = true, value: PlaybackMode | null = null, revision = 0;
  let stop: (() => void) | undefined, initial: Promise<void> | undefined;
  let pending: Promise<void> = Promise.resolve(), writing = false, buffered: PlaybackMode | undefined;
  const listeners = new Set<() => void>();
  const live = () => { if (!active) throw new Error('Playback mode service has stopped'); };
  function publish(next: PlaybackMode) {
    if (!active || next === value) return;
    value = next;
    for (const listener of [...listeners]) listener();
  }
  function receive(mode: string) {
    if (!active) return;
    const next = checked(mode);
    revision++;
    if (writing) buffered = next;
    else publish(next);
  }
  function initialize() {
    live();
    return initial ??= (async () => {
      const unlisten = await backend.on('queue', snapshot => {
        if (!active) return;
        receive(snapshot.playbackMode);
        receiveQueue(snapshot);
      });
      if (!active) { unlisten(); live(); }
      stop = unlisten;
      const request = revision;
      const snapshot = await backend.readQueue();
      live();
      if (request === revision) {
        publish(checked(snapshot.playbackMode));
        receiveQueue(snapshot);
      }
    })();
  }
  function enqueue(select: (current: PlaybackMode) => string) {
    live();
    const operation = pending.then(async () => {
      await initialize(); live();
      const next = checked(select(value!));
      if (next === value) return;
      writing = true; buffered = undefined;
      try {
        await backend.setPlaybackMode(next); live();
        publish(buffered ?? next);
      } finally { writing = false; buffered = undefined; }
    });
    pending = operation.catch(() => {});
    return operation;
  }
  const controller: PlaybackModeController = {
    getSnapshot: () => value,
    subscribe(listener) { live(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    async read() { await initialize(); await pending; live(); return value!; },
    set: mode => enqueue(() => mode),
    toggle: () => enqueue(mode => mode === 'shuffle' ? 'repeat' : mode === 'repeat' ? 'fixed' : 'shuffle'),
  };
  return { controller, initialize, receive, dispose() { active = false; stop?.(); stop = undefined; listeners.clear(); } };
}
