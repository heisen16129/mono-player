import type { LibraryPanelService, LibraryPanelSnapshot } from '../../../packages/plugin-contracts/src/ui-layout';

export interface PanelStorage { readWidth(): Promise<unknown>; writeWidth(width: number): Promise<void> }
export interface PanelEnvironment {
  now(): number;
  reducedMotion(): boolean;
  requestFrame(callback: (now: number) => void): number;
  cancelFrame(id: number): void;
  listenDrag(move: (x: number) => void, finish: () => void): () => void;
}

const MIN_WIDTH = 220;
const MAX_WIDTH = 260;
const REOPEN_THRESHOLD = 20;
const COLLAPSE_DISTANCE = 64;

export function createLibraryPanelService(storage: PanelStorage, environment?: PanelEnvironment): LibraryPanelService & { dispose(): Promise<void> } {
  let snapshot: LibraryPanelSnapshot = Object.freeze({ width: 260, displayedWidth: 260, resizing: false });
  let active = true, startX = 0, startWidth = 260, loadRevision = 0, changeRevision = 0, gesture = 0;
  let minimumReachedX: number | undefined, frame: number | undefined, stopListening: (() => void) | undefined;
  let writes = Promise.resolve(), stopping: Promise<void> | undefined;
  let hydration: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  function publish(patch: Partial<LibraryPanelSnapshot>) {
    if (!active) return;
    if (Object.entries(patch).every(([key, value]) => snapshot[key as keyof LibraryPanelSnapshot] === value)) return;
    snapshot = Object.freeze({ ...snapshot, ...patch });
    for (const listener of [...listeners]) listener();
  }
  function cancelFrame() { if (frame !== undefined) environment?.cancelFrame(frame); frame = undefined; }
  function setWidth(width: number, animated = false) {
    changeRevision++; cancelFrame();
    if (!animated || !environment || environment.reducedMotion()) { publish({ width, displayedWidth: width }); return; }
    const from = snapshot.displayedWidth, started = environment.now();
    publish({ width });
    const tick = (now: number) => {
      if (!active) return;
      const progress = Math.max(0, Math.min(1, (now - started) / 240));
      frame = undefined;
      publish({ displayedWidth: from + (width - from) * (1 - (1 - progress) ** 3) });
      if (active && progress < 1) frame = environment.requestFrame(tick);
    };
    if (active) frame = environment.requestFrame(tick);
  }
  const clamp = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));
  function finish() {
    if (!snapshot.resizing) return;
    stopListening?.(); stopListening = undefined;
    publish({ resizing: false });
    const width = snapshot.width;
    writes = writes.catch(() => {}).then(() => storage.writeWidth(width));
    void writes.catch(error => console.warn('Layout width could not be saved', error));
  }
  function move(x: number) {
    if (!active || !snapshot.resizing) return;
    const delta = x - startX;
    if (startWidth === 0) {
      if (delta < REOPEN_THRESHOLD) return;
      setWidth(MIN_WIDTH, true); startWidth = MIN_WIDTH; startX = x; minimumReachedX = x; return;
    }
    const width = startWidth + delta;
    if (width <= MIN_WIDTH) {
      minimumReachedX ??= x;
      if (minimumReachedX - x >= COLLAPSE_DISTANCE) {
        setWidth(0, true); startWidth = 0; startX = x; minimumReachedX = undefined;
      } else if (snapshot.width !== MIN_WIDTH) setWidth(MIN_WIDTH);
      return;
    }
    minimumReachedX = undefined;
    setWidth(clamp(width), frame !== undefined);
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!active) throw new Error('Library panel service has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    loadLibraryPanelWidth() {
      if (!active) return Promise.reject(new Error('Library panel service has stopped'));
      if (!hydration) {
        const epoch = ++loadRevision, revision = changeRevision;
        hydration = (async () => {
          const width = await storage.readWidth();
          if (!active || epoch !== loadRevision || revision !== changeRevision || snapshot.resizing) return;
          if (typeof width === 'number' && Number.isFinite(width)) setWidth(width === 0 ? 0 : clamp(width));
        })();
        void hydration.catch(() => { hydration = undefined; });
      }
      return hydration;
    },
    startLibraryPanelResize(event) {
      if (!active) throw new Error('Library panel service has stopped');
      if (event.button !== 0) return () => {};
      if (!environment) throw new Error('Library panel drag requires a browser runtime');
      event.preventDefault(); event.stopPropagation(); changeRevision++;
      const generation = ++gesture;
      stopListening?.();
      startX = event.clientX; startWidth = snapshot.width;
      minimumReachedX = snapshot.width === MIN_WIDTH ? event.clientX : undefined;
      publish({ resizing: true });
      if (active) stopListening = environment.listenDrag(move, finish);
      let released = false;
      return () => {
        if (released || !active || generation !== gesture) return;
        released = true; finish(); cancelFrame(); publish({ displayedWidth: snapshot.width });
      };
    },
    dispose() {
      if (stopping) return stopping;
      finish(); active = false; loadRevision++; cancelFrame(); listeners.clear();
      return stopping = writes;
    },
  };
}
