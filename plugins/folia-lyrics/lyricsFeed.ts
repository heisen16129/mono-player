import type { LyricsStyleSnapshot } from '../../packages/plugin-contracts/src/lyrics-style';
import type { PlaybackState } from '../../packages/plugin-contracts/src/playback-events';
import type { PageClient } from '../../src/plugins/connection/client';

type Client = Pick<PageClient, 'request' | 'subscribe'>;
const topic = 'lyrics.content.changed';
const speedOf = (speed: unknown) => typeof speed === 'number' && Number.isFinite(speed) && speed > 0 ? speed : 1;
export function sourceKey(value?: string | null) {
  if (!value) return '';
  const path = value.replace(/\\/g, '/').replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\//, '');
  return /^(?:[a-z]:\/|\/\/)/i.test(path) ? path.toLowerCase() : value;
}

export function activeLineAt(lines: ReadonlyArray<{ startTime: number }>, time: number) {
  let low = 0, high = lines.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (lines[middle].startTime <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export function createLyricsFeed(client: Client, publish: (value: LyricsStyleSnapshot) => void, now = () => performance.now()) {
  const lifetime = new AbortController();
  let snapshot: LyricsStyleSnapshot | undefined, subscription: {close: () => Promise<void>} | undefined;
  let anchor = { position: 0, at: now(), playing: false, speed: 1 };
  let currentSample: PlaybackState | undefined, obsoletePath = '', pendingPath = '', generation = 0, stateVersion = 0;
  let eventDriven = false, stopped = false;
  function position(at = now()) {
    const seconds = anchor.position + (anchor.playing ? Math.max(0, at - anchor.at) * anchor.speed / 1000 : 0);
    return Math.max(0, Math.min(snapshot?.duration ?? Infinity, seconds));
  }
  function accept(value: LyricsStyleSnapshot) {
    if (stopped || !value || !Array.isArray(value.lines)) return;
    const nextPath = sourceKey(value.source), previousPath = sourceKey(snapshot?.source);
    if (pendingPath && nextPath && nextPath !== pendingPath) return;
    const changed = !snapshot || nextPath !== previousPath || (!nextPath && snapshot.title !== value.title);
    if (changed && nextPath && currentSample?.currentPath && sourceKey(currentSample.currentPath) !== nextPath && !pendingPath) {
      obsoletePath = sourceKey(currentSample.currentPath);
    }
    if (pendingPath && (!nextPath || pendingPath === nextPath)) pendingPath = '';
    const sampleMatches = currentSample && (!nextPath || nextPath === sourceKey(currentSample.currentPath));
    if (changed || !currentSample) {
      const sample = sampleMatches ? currentSample : undefined;
      anchor = { position: sample?.position ?? value.currentTime, at: now(),
        playing: sample?.isPlaying ?? value.isPlaying, speed: speedOf(sample?.speed ?? value.playbackSpeed) };
    }
    snapshot = { ...value, isPlaying: anchor.playing, duration: sampleMatches ? currentSample?.duration ?? value.duration : value.duration };
    publish(snapshot);
  }
  async function oneShot(expected = '') {
    const request = ++generation;
    const value = await client.request<LyricsStyleSnapshot>('lyrics.snapshot', {}, { signal: lifetime.signal });
    if (!stopped && request === generation && (!expected || !value.source || sourceKey(value.source) === expected)) accept(value);
  }
  return {
    position,
    get stateVersion() { return stateVersion; },
    async start(methods: readonly string[]) {
      if (stopped) return;
      if (methods.includes(topic)) {
        try {
          let latest: LyricsStyleSnapshot | undefined;
          eventDriven = true;
          const result = await client.subscribe(topic, value => {
            latest = value as LyricsStyleSnapshot;
            if (subscription) accept(latest);
          });
          if (stopped) { void result.close().catch(() => {}); return; }
          subscription = result;
          accept(latest ?? result.initial as LyricsStyleSnapshot);
          if (snapshot) return;
          subscription = undefined;
          await result.close();
          eventDriven = false;
        } catch (error) {
          if (stopped || (error as { code?: string })?.code !== 'UNSUPPORTED') throw error;
          eventDriven = false;
        }
      }
      await oneShot();
    },
    onState(sample: PlaybackState) {
      if (stopped || snapshot?.preview || !sample || !Number.isFinite(sample.position) || typeof sample.isPlaying !== 'boolean') return;
      const path = sourceKey(sample.currentPath), previousSamplePath = sourceKey(currentSample?.currentPath);
      const contentPath = sourceKey(snapshot?.source);
      if (path && path === obsoletePath && contentPath && path !== contentPath) return;
      if (path) obsoletePath = '';
      currentSample = sample;
      stateVersion++;
      if (path && ((contentPath && path !== contentPath) || (pendingPath && path !== pendingPath)
          || (!contentPath && previousSamplePath && path !== previousSamplePath))) {
        if (pendingPath !== path) {
          pendingPath = path;
          if (snapshot?.lines.length) {
            snapshot = { ...snapshot, lines: [], activeLyricIndex: -1, lyricsPending: true };
            publish(snapshot);
          }
          if (!eventDriven) void oneShot(path).catch(error => { if (!stopped) console.warn(error); });
        }
      }
      const speed = speedOf(sample.speed), at = now();
      if (anchor.playing !== sample.isPlaying || anchor.speed !== speed || path !== previousSamplePath
          || Math.abs(sample.position - position(at)) > .05) {
        anchor = { position: sample.position, at, playing: sample.isPlaying, speed };
      }
      if (snapshot && !pendingPath) {
        const duration = sample.duration ?? snapshot.duration;
        if (duration !== snapshot.duration || sample.isPlaying !== snapshot.isPlaying) {
          snapshot = { ...snapshot, duration, isPlaying: sample.isPlaying };
          publish(snapshot);
        }
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      lifetime.abort();
      void subscription?.close().catch(() => {});
    },
  };
}
