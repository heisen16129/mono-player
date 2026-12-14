import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { connectPageHost, type ConnectedPageClient } from '../../../src/plugin-host/isolated-page/connect';
import { createPluginConfig } from '../../../src/plugins/plugin-config/client';
import type { LyricsDocument, LyricsInput } from '../../../packages/plugin-contracts/src/lyrics';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';
import manifest from '../manifest.json';
import { positionAt, readTrackLyrics, sameSource, type AdvancedTrack, type Clock } from './playbackTimeline';

type Fields = typeof manifest.configSchema.fields;
type Values = { [Key in keyof Fields]: Fields[Key]['default'] };
const defaults = Object.fromEntries(Object.entries(manifest.configSchema.fields).map(([key, field]) => [key, field.default])) as Values;
const playbackService = 'mono.playback-host-service';
const playbackEvents = ['advanced', 'clockChanged', 'coverChanged'] as const;
const legacyEvents = ['advanced', 'state', 'coverChanged'] as const;
interface PlaybackState { currentPath: string | null; position: number; isPlaying: boolean; speed: number; duration?: number | null }
interface TrackAdvanced { source?: string; track?: AdvancedTrack | null; position?: number }
type Capabilities = { permissions: string[]; methods: string[] };

export function useLyricsStage() {
  const snapshot = shallowRef<LyricsStyleSnapshot>();
  const config = shallowRef(defaults);
  const now = ref(0);
  const clock = shallowRef<Clock>({ position: 0, sampledAt: 0, playing: false, speed: 1 });
  const status = ref('正在读取歌词…');
  const seek = shallowRef<(seconds: number) => void>();
  const time = computed(() => positionAt(clock.value, now.value, snapshot.value?.duration ?? null)
    + (snapshot.value?.lyricTimeOffset ?? 0));

  const lifetime = new AbortController();
  let frame = 0, previewTimer = 0, snapshotTimer = 0, reconnectTimer = 0;
  let client: ConnectedPageClient | undefined;
  let description: Capabilities | undefined;
  let sourceEpoch = 0, anchorEpoch = 0;
  let source: string | undefined, trackPath: string | undefined, pendingPath: string | undefined;
  let trackRequest: AbortController | undefined;
  let coverVersion: number | undefined;
  let reconnectAttempted = false, mounting = false;
  let preview = false;
  let liveTypography: LyricsStyleSnapshot['typography'] | null = null;
  const open = () => !lifetime.signal.aborted;
  const empty: LyricsStyleSnapshot = { title: '', artist: '', album: '', cover: null, currentTime: 0,
    duration: null, isPlaying: false, activeLyricIndex: -1, lyricTimeOffset: 0, lines: [] };

  function stop() {
    lifetime.abort();
    trackRequest?.abort();
    clearTimeout(previewTimer); clearTimeout(snapshotTimer); clearTimeout(reconnectTimer);
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', onVisibility);
  }
  onScopeDispose(() => { stop(); client?.close(); });

  function seekAnchor(position: number, playing: boolean, speed = clock.value.speed) {
    anchorEpoch++;
    clock.value = { position, sampledAt: performance.now(), playing, speed };
  }
  function applySnapshot(next: LyricsStyleSnapshot, epoch: number, anchor: number, preserveLocalLines: boolean) {
    if (!open() || epoch !== sourceEpoch) return;
    const previous = snapshot.value;
    const same = sameSource(next.source, source);
    if (!same) {
      source = next.source;
      trackPath = undefined;
      coverVersion = undefined;
    }
    const lines = preserveLocalLines && same && !next.lines.length && previous?.lines.length ? previous.lines : next.lines;
    snapshot.value = { ...next, lines, typography: liveTypography ?? next.typography, isPlaying: anchor === anchorEpoch ? next.isPlaying : clock.value.playing };
    if (anchor === anchorEpoch || (!same && next.source)) seekAnchor(next.currentTime, next.isPlaying);
    if (!lines.length && same && trackRequest && !trackRequest.signal.aborted) return;
    status.value = lines.length ? '' : '暂无歌词';
  }

  async function refresh(expected?: string, retry = true) {
    const epoch = sourceEpoch, anchor = anchorEpoch;
    try {
      const next = await client!.request<LyricsStyleSnapshot>('lyrics.snapshot', {}, { signal: lifetime.signal });
      if (!open() || epoch !== sourceEpoch) return;
      if (expected && next.source && !sameSource(expected, next.source)) {
        // Native advance may reach the plugin before the host stage props change.
        if (retry) queueRefresh(expected, 140, false);
        return;
      }
      if (expected && !next.source && snapshot.value?.title && snapshot.value.title !== next.title) return;
      if (expected && !next.source) next.source = expected;
      preview = next.preview === true;
      applySnapshot(next, epoch, anchor, Boolean(expected));
    } catch (error) {
      if (open() && !snapshot.value) status.value = '暂时无法读取歌词';
    }
  }
  function queueRefresh(expected?: string, delay = 80, retry = true) {
    clearTimeout(snapshotTimer);
    snapshotTimer = window.setTimeout(() => { if (open()) void refresh(expected, retry); }, delay);
  }
  function onVisibility() {
    if (document.hidden || !open()) return;
    // A suspended window may miss clock samples; this is not a periodic read.
    if (!preview) queueRefresh();
  }

  function onState(data: unknown) {
    const state = data as PlaybackState;
    if (!open() || !state || !Number.isFinite(state.position) || typeof state.isPlaying !== 'boolean') return;
    const path = state.currentPath;
    if (path && source && !sameSource(path, source) && !sameSource(path, trackPath)) {
      if (pendingPath !== path) { pendingPath = path; queueRefresh(undefined, 150); }
      return;
    }
    if (sameSource(path, source) || sameSource(path, trackPath)) pendingPath = undefined;
    if (path && !source && pendingPath !== path) {
      pendingPath = path; queueRefresh(undefined, 150);
    }
    const base = snapshot.value;
    if (!base) return;
    const duration = typeof state.duration === 'number' && Number.isFinite(state.duration) ? state.duration : base.duration;
    const speed = Number.isFinite(state.speed) && state.speed > 0 ? state.speed : clock.value.speed;
    const predicted = positionAt(clock.value, performance.now(), duration);
    if (state.isPlaying !== clock.value.playing || speed !== clock.value.speed || Math.abs(state.position - predicted) > .025) {
      seekAnchor(state.position, state.isPlaying, speed);
    }
    if (base.duration !== duration || base.isPlaying !== state.isPlaying) snapshot.value = { ...base, duration, isPlaying: state.isPlaying };
  }

  function onCover(data: unknown) {
    const event = data as { path?: string; coverVersion?: number };
    if (!open() || !source || (!sameSource(event?.path, source) && !sameSource(event?.path, trackPath))
        || event.coverVersion === coverVersion) return;
    coverVersion = event.coverVersion;
    queueRefresh(source);
  }

  function onAdvanced(data: unknown) {
    const event = data as TrackAdvanced;
    if (!open() || !event || typeof event.source !== 'string') return;
    if (!event.source || !event.track) { queueRefresh(); return; }
    const nextSource = event.source;
    const nextTrack = event.track;
    if (sameSource(nextSource, source)) {
      seekAnchor(event.position ?? 0, true);
      return;
    }
    sourceEpoch++;
    trackRequest?.abort();
    const epoch = sourceEpoch;
    source = nextSource;
    trackPath = nextTrack.path;
    pendingPath = undefined;
    coverVersion = undefined;
    const previous = snapshot.value;
    const currentTime = event.position ?? 0;
    seekAnchor(currentTime, true);
    // The canonical cover is supplied once by the host snapshot, not by transient worker URLs.
    snapshot.value = { ...empty, typography: previous?.typography, source,
      title: nextTrack.title ?? '', artist: Array.isArray(nextTrack.artist) ? nextTrack.artist.join(' / ') : nextTrack.artist ?? '',
      album: nextTrack.album ?? '', currentTime, duration: nextTrack.duration ?? null, isPlaying: true };
    status.value = '';
    queueRefresh(nextSource);
    if (!description?.methods.includes('lyrics.parse')) return;
    const request = new AbortController();
    trackRequest = request;
    const current = () => open() && epoch === sourceEpoch && !request.signal.aborted;
    void readTrackLyrics(nextTrack, async () => {
      if (!description?.methods.includes('lyrics.resolveCurrent')) return null;
      for (let i = 0; ; i++) {
        try { return await client!.request<LyricsInput | null>('lyrics.resolveCurrent', { source: nextSource }, { signal: request.signal }); }
        catch (error) {
          if ((error as { code?: string })?.code !== 'CONFLICT' || i >= 2 || !current()) throw error;
          await new Promise(resolve => window.setTimeout(resolve, 35));
          if (!current()) return null;
        }
      }
    }, input => client!.request<LyricsDocument | null>('lyrics.parse', input, { signal: request.signal }), current)
      .then(lines => {
        if (!current() || !snapshot.value || snapshot.value.lines.length || !lines) return;
        snapshot.value = { ...snapshot.value, lines };
        status.value = lines.length ? '' : '暂无歌词';
      }).catch(() => {
        if (current() && !snapshot.value?.lines.length) status.value = '暂时无法读取歌词';
      }).finally(() => {
        if (trackRequest === request) trackRequest = undefined;
      });
  }

  async function connectPlayback() {
    if (!open() || mounting || !description) return;
    mounting = true;
    let namespaceMounted = false;
    const fail = () => {
      if (!open() || reconnectAttempted) return;
      reconnectAttempted = true;
      seek.value = undefined;
      reconnectTimer = window.setTimeout(() => {
        void client!.remote.$unmount(playbackService).catch(() => {}).then(() => {
          if (!open()) return;
          void connectPlayback();
          queueRefresh();
        });
      }, 500);
    };
    try {
      const control = description.permissions.includes('playback.control');
      const events = !preview && description.permissions.includes('services.subscribe');
      if (!control && !events) return;
      const methods: Array<'seek' | 'readState'> = control ? ['seek'] : [];
      if (events) methods.push('readState');
      let topics: ReadonlyArray<typeof playbackEvents[number] | 'state'> = events ? playbackEvents : [];
      const mount = () => client!.remote.$mount({
        namespace: playbackService, methods, events: topics,
      }, { signal: lifetime.signal });
      const playback = await mount().catch(async error => {
        if (!events || !open() || (error as { code?: string })?.code !== 'PERMISSION_DENIED') throw error;
        // Previous desktop hosts have state push but not the sparse clock topic.
        topics = legacyEvents;
        return mount();
      });
      namespaceMounted = true;
      if (!open()) return;
      if (control) seek.value = seconds => { void playback.seek({ seconds }).catch(() => {}); };
      if (events) {
        const callbacks = { advanced: onAdvanced, clockChanged: onState, state: onState, coverChanged: onCover };
        await Promise.all(topics.map(async topic => {
          const subscription = await playback.$subscribe(topic, callbacks[topic]);
          if (!open()) { await subscription.close().catch(() => {}); return; }
          // The provider can be restarted. Rebind once, and refresh the clock once.
          void subscription.done.then(fail, fail);
        }));
        const epoch = sourceEpoch;
        const anchor = anchorEpoch;
        void playback.readState<PlaybackState>({}).then(state => {
          if (epoch === sourceEpoch && anchor === anchorEpoch) onState(state);
        }).catch(() => {});
      }
    } catch (error) {
      if (open()) {
        if (namespaceMounted) await client!.remote.$unmount(playbackService).catch(() => {});
        fail();
      }
    } finally { mounting = false; }
  }

  onMounted(() => {
    const tick = (timestamp: number) => { now.value = timestamp; if (open()) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVisibility);
    void connectPageHost({ signal: lifetime.signal }).then(async connected => {
      if (!open()) { connected.close(); return; }
      client = connected;
      client.onClose?.(stop);
      void createPluginConfig(client).watch<Values>(value => { if (open()) config.value = { ...defaults, ...value.value }; }).catch(() => {});
      const capabilities = client.request<Capabilities>('host.describe', {}, { signal: lifetime.signal });
      const initial = refresh();
      [description] = await Promise.all([capabilities, initial]);
      if (!open()) return;
      if (!preview && description.methods.includes('lyrics.appearance.snapshot')) {
        let receivedChange = false;
        const applyTypography = (value: unknown) => {
          if (!open() || !value || typeof value !== 'object' || !snapshot.value) return;
          const typography = value as NonNullable<LyricsStyleSnapshot['typography']>;
          if (typeof typography.glow !== 'string' || typeof typography.highlight !== 'string') return;
          liveTypography = typography;
          snapshot.value = { ...snapshot.value, typography };
        };
        void connected.subscribe('lyrics.appearance.changed', value => {
          receivedChange = true;
          applyTypography(value);
        }).then(({ initial }) => {
          if (!receivedChange) applyTypography(initial);
        }).catch(() => {});
      }
      void connectPlayback();
      // The editor's synthetic preview uses its own time and sample data, not live playback events.
      if (preview) {
        const tickPreview = async () => {
          if (!open()) return;
          if (!document.hidden) await refresh();
          if (open()) previewTimer = window.setTimeout(tickPreview, 650);
        };
        previewTimer = window.setTimeout(tickPreview, 650);
      }
    }).catch(() => { if (open()) status.value = '无法连接 Mono 歌词页'; });
  });
  return { snapshot, config, time, status, seek };
}
