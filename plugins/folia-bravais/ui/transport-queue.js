function queueIdentity(value) {
  const slash = String.fromCharCode(92);
  return typeof value !== 'string' ? null : (value[1] === ':' || value.startsWith(slash.repeat(2)))
    ? value.split(slash).join('/').toLowerCase() : value;
}
// Only reject positions we can prove have no target. Mono still selects the
// actual track, including the queued-next override and the shuffled order.
export function canStepQueue(snapshot, method, path) {
  const sources = snapshot?.sources;
  if (!Array.isArray(sources) || !sources.some(source => typeof source === 'string' && source.length)) return false;
  if (method === 'previous' && snapshot.playbackMode === 'once') return false;
  if (snapshot.playbackMode !== 'order') return true;
  const current = queueIdentity(snapshot.currentSource || path);
  const i = Number.isInteger(snapshot.currentIndex) && snapshot.currentIndex >= 0 && snapshot.currentIndex < sources.length
    ? snapshot.currentIndex : (current ? sources.findIndex(source => queueIdentity(source) === current) : -1);
  if (i < 0) return true; // A detached direct play can still have an explicit next item.
  return method === 'previous' ? i > 0 : i < sources.length - 1;
}

const FOLIA_PLAYBACK_MODES = ['shuffle', 'repeat', 'fixed'];

export function createTransportQueue({ report, changed }) {
  let queue, snapshot, stamp = 0, timer, changingMode = false;
  const methods = ['readQueue', 'setPlaybackMode', 'replaceQueue', 'startQueue', 'previous', 'next'];
  const can = method => methods.includes(method) && Object.hasOwn(queue?.descriptor?.methods ?? {}, method);

  async function read() {
    if (!can('readQueue')) return;
    const request = ++stamp;
    try {
      const value = await queue.call('readQueue', {});
      if (request !== stamp) return;
      snapshot = value;
      changed(snapshot);
    } catch (error) {
      if (request !== stamp) return;
      report(error);
    }
  }
  return {
    can,
    canStep(method, path) { return can(method) && canStepQueue(snapshot,method,path); },
    refresh: read,
    setQueue(handle) { queue = handle; if (!can('readQueue')) return; void read(); },
    get mode() { return snapshot?.playbackMode; },
    get snapshot() { return snapshot; },
    get modeBusy() { return changingMode; },
    neighbors(path) {
      const slash = String.fromCharCode(92);
      const source = value => typeof value !== 'string' ? null : (value[1] === ':' || value.startsWith(slash.repeat(2))) ? value.split(slash).join('/').toLowerCase() : value;
      const tracks = snapshot?.tracks ?? [];
      if (!path || !tracks.length || snapshot.playbackMode === 'shuffle') return {};
      const advertised = snapshot.currentIndex;
      const key = source(path);
      const match = track => source(track?.path ?? track?.source) === key;
      const index = Number.isInteger(advertised) && match(tracks[advertised]) ? advertised : tracks.findIndex(match);
      if (index < 0) return {};
      const loop = snapshot.playbackMode === 'repeat' && tracks.length > 1;
      return {
        previousTitle: (tracks[index - 1] ?? (loop ? tracks.at(-1) : null))?.title,
        nextTitle: (tracks[index + 1] ?? (loop ? tracks[0] : null))?.title,
      };
    },
    async cycleMode(onError = report) {
      if (!can('setPlaybackMode') || changingMode || !snapshot?.playbackMode) return;
      const mode = FOLIA_PLAYBACK_MODES[(FOLIA_PLAYBACK_MODES.indexOf(snapshot.playbackMode) + 1) % FOLIA_PLAYBACK_MODES.length];
      changingMode = true;
      changed(snapshot);
      try { await queue.call('setPlaybackMode', { playbackMode: mode }); await read(); }
      catch (error) { onError(error); }
      finally { changingMode = false; if (queue && snapshot) changed(snapshot); }
    },
    changed(value) {
      if (Array.isArray(value?.tracks) && typeof value.playbackMode === 'string') {
        stamp++; clearTimeout(timer); snapshot = value;
        changed(snapshot); return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { void read(); }, 100);
    },
    dispose() {
      stamp++; queue = undefined; clearTimeout(timer);
    },
  };
}