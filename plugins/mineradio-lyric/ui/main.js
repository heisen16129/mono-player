import manifest from '../manifest.json';
import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { createPluginConfig } from '../../../src/plugins/plugin-config/client';
import { decodeAudioFrame } from '../../../src/plugins/playback/audioFrameCodec';
import { toLyrics } from './lyrics.mjs';
import { mergeTrackSnapshot, readNewTrackLyrics, stageFallbackTitle } from './trackLyrics.mjs';
import './stage.css';

const status = document.querySelector('#mineradio-status');
const presets = manifest.configSchema.fields.preset.options.slice(0, 9).map(option => option.id);
const lifetime = new AbortController();
const connection = connectPageHost({ signal: lifetime.signal });
const requestFrame = requestAnimationFrame.bind(window);

let runtime;
let lastSnapshot;
let lines;
let stopConfig;
let audioSubscription;
const playbackSubscriptions = new Set();
let stopLyrics;
let settings;
let variant;

function applySettings() {
  if (!settings || !runtime) return;
  const preset = variant ?? Math.max(0, presets.indexOf(settings.preset));
  let motion;
  try { motion = JSON.parse(settings['motion' + preset]); } catch { motion = {}; }
  runtime.configure(preset, motion);
}

function stop() {
  if (lifetime.signal.aborted) return;
  lifetime.abort();
  stopConfig?.().catch(() => {});
  audioSubscription?.close().catch(() => {});
  stopLyrics?.().catch(() => {});
  for (const sub of playbackSubscriptions) void sub.close().catch(() => {});
  playbackSubscriptions.clear();
  runtime?.dispose();
}

window.addEventListener('pagehide', stop, { once: true });

async function start() {
  const client = await connection;
  client.onClose?.(stop);
  const [{ default: startRuntime }, { default: markup }] = await Promise.all([
    import('./generated/runtime.js'), import('./generated/markup.js'),
    import('./generated/upstream.css'),
  ]);
  const config = createPluginConfig(client);
  const description = await client.request('host.describe', {}, { signal: lifetime.signal });
  const writable = description.permissions.includes('config.write');
  document.body.classList.toggle('mineradio-read-only', !writable);

  const memory = new Map([['mineradio-startup-fast-skip-v1', '1'], ['mineradio-diy-player-mode-v1', '1']]);
  const storage = {
    getItem(key) { return memory.get(key) ?? null; },
    setItem(key, value) { memory.set(key, String(value)); },
    removeItem(key) { memory.delete(key); },
    key(index) { return [...memory.keys()][index] ?? null; },
    get length() { return memory.size; },
  };

  let workshopLayer;
  let workshopRoot;
  function workshop(layer) {
    workshopLayer = layer;
    const root = document.createElement('div');
    root.id = 'mineradio-workshop-root';
    layer.append(root);
    workshopRoot = root;
    if (window.__mineRadioWorkshopRoot) window.__mineRadioWorkshopRoot.unmount();
    const ready = Promise.all([import('./generated/workshop.js'), import('./generated/workshop.css')]).then(([module]) => {
      if (lifetime.signal.aborted || !root.isConnected) return false;
      module.mountWorkshop(root);
      return true;
    }).catch(console.warn);
    return {
      contentWindow: window,
      style: root.style,
      setAttribute() {},
      set onload(callback) { void ready.then(mounted => { if (mounted) callback(); }); },
    };
  }
  const observer = new MutationObserver(() => {
    if (workshopLayer && !workshopLayer.isConnected) {
      window.__mineRadioWorkshopRoot?.unmount();
      window.__mineRadioWorkshopRoot = null;
      workshopLayer = null;
      workshopRoot = null;
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  lifetime.signal.addEventListener('abort', () => {
    observer.disconnect();
    if (workshopRoot) window.__mineRadioWorkshopRoot?.unmount();
  }, { once: true });

  let saving = Promise.resolve();
  function save(preset, motion) {
    if (!writable) return;
    saving = saving.catch(() => {}).then(async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const snapshot = await config.get({ signal: lifetime.signal });
        const value = { ...snapshot.value };
        if (motion) value['motion' + preset] = JSON.stringify(motion);
        else value.preset = presets[preset];
        try {
          await config.set(snapshot, value, { signal: lifetime.signal });
          return;
        } catch (error) {
          if (error.code !== 'CONFLICT' || attempt) throw error;
        }
      }
    });
    void saving.catch(error => {
      if (lifetime.signal.aborted) return;
      console.warn(error);
      runtime?.showMessage('MineRadio 动效设置保存失败');
    });
  }

  document.body.insertAdjacentHTML('beforeend', markup);
  runtime = startRuntime({
    storage, workshop, save, signal: lifetime.signal,
    requestFrame: callback => requestFrame(time => { if (!lifetime.signal.aborted) callback(time); }),
    fetch: (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.startsWith('assets/skull-decimation-points.bin')) {
        return fetch(new URL('./generated/skull.bin', import.meta.url), init);
      }
      return Promise.resolve(new Response('{}', { headers: { 'content-type': 'application/json' } }));
    },
  });
  stopConfig = await config.watch(({ value }) => {
    settings = value;
    applySettings();
  });
  if (lifetime.signal.aborted) { await stopConfig(); return; }

  let advancedGeneration = 0;
  let transition;
  let checkedEmptySource;
  let directRequest;
  function showSnapshot(input) {
    const snapshot = { ...input };
    if (Number.isInteger(snapshot.variant) && snapshot.variant >= 0 && snapshot.variant < presets.length) {
      document.body.classList.add('mineradio-host-settings');
      if (variant !== snapshot.variant) {
        variant = snapshot.variant;
        applySettings();
      }
    }
    const renderedLyrics = toLyrics(snapshot.lines);
    // Parse results and appearance snapshots need not serialize keys in the same order.
    const key = JSON.stringify(renderedLyrics);
    snapshot.lyrics = key === lines && lastSnapshot ? lastSnapshot.lyrics : renderedLyrics;
    if (snapshot.associatedArtwork) snapshot.cover = associatedCover(snapshot.associatedArtwork);
    if (snapshot.lines.length && sameSource(checkedEmptySource, snapshot.source)) checkedEmptySource = undefined;
    snapshot.fallbackTitle = stageFallbackTitle(snapshot, checkedEmptySource);
    runtime.update(snapshot);
    lines = key;
    lastSnapshot = snapshot;
    status.textContent = '';
  }

  async function onAdvanced({ source, track, position }) {
    ++advancedGeneration;
    directRequest?.abort();
    checkedEmptySource = undefined;
    status.textContent = '';
    transition = undefined;
    if (!track || !source || !description.methods.includes('lyrics.parse')) return;
    const alreadyCurrent = sameSource(lastSnapshot?.source, source) && lastSnapshot.title === track.title;
    transition = { source, title: track.title, directLines: undefined, awaitingHost: !alreadyCurrent };
    // This event can arrive before the lyrics page has loaded anything for the track.
    const snapshot = {
      ...(lastSnapshot ?? {}),
      source, title: track.title, artist: Array.isArray(track.artist) ? track.artist.join(' / ') : track.artist ?? '',
      album: track.album ?? '', cover: track.artwork ?? null, associatedArtwork: track.associatedArtwork ?? null,
      currentTime: Number(position) || 0, duration: track.duration ?? null,
      isPlaying: latestClock && sameSource(latestClock.currentPath, source) ? latestClock.isPlaying : (lastSnapshot?.isPlaying ?? false),
      keepClock: false, lyricsPending: true, activeLyricIndex: -1, lyricTimeOffset: 0, lines: [],
      ...(alreadyCurrent && lastSnapshot.lines.length ? {
        lines: lastSnapshot.lines, lyricTimeOffset: lastSnapshot.lyricTimeOffset, lyricsPending: false,
      } : {}),
    };
    showSnapshot(snapshot);
    if (latestClock && sameSource(latestClock.currentPath, source)) runtime.setPlayback(latestClock);
    await loadTrackLyrics(snapshot, track);
  }

  async function loadTrackLyrics(snapshot, track) {
    const { source } = snapshot;
    const generation = advancedGeneration;
    const request = new AbortController();
    directRequest = request;
    const isCurrent = () => !lifetime.signal.aborted && !request.signal.aborted && generation === advancedGeneration;
    const requestOptions = { signal: request.signal };
    try {
      const next = await readNewTrackLyrics(track,
        async () => {
          if (!description.methods.includes('lyrics.resolveCurrent')) return undefined;
          for (let attempt = 0; attempt < 3 && isCurrent(); attempt++) {
            try { return await client.request('lyrics.resolveCurrent', { source }, requestOptions); }
            catch (error) {
              if (error.code !== 'CONFLICT' || attempt === 2) throw error;
              // The native event can arrive before the host has published its current-track state.
              await new Promise(resolve => setTimeout(resolve, 25));
            }
          }
          return null;
        },
        input => client.request('lyrics.parse', input, requestOptions),
        isCurrent,
      );
      if (!isCurrent() || !next || !sameSource(lastSnapshot?.source, source) || lastSnapshot.lines.length) return;
      if (next.length && transition) transition.directLines = next;
      else if (!next.length) checkedEmptySource = lastSnapshot.source;
      showSnapshot({ ...lastSnapshot, keepClock: true, lyricsPending: false, lines: next });
    } catch (error) {
      if (isCurrent()) console.warn('MineRadio direct lyrics request failed; using the host snapshot', error);
    } finally {
      if (directRequest === request) directRequest = undefined;
    }
  }
  lifetime.signal.addEventListener('abort', () => directRequest?.abort(), { once: true });

  const coverCache = new Map();
  let coverService;
  function associatedCover(url) {
    if (!coverCache.has(url)) {
      coverCache.set(url, null);
      const service = coverService ??= client.remote.$mount({ namespace: 'mono.artwork-host-service', methods: ['readRemote'] }, { signal: lifetime.signal });
      void service.then(api => api.readRemote({ url })).then(result => {
        if (lifetime.signal.aborted) return;
        coverCache.set(url, result.url);
        if (lastSnapshot?.associatedArtwork === url) runtime.setCover(result.url);
      }).catch(error => {
        if (!lifetime.signal.aborted) {
          console.warn('MineRadio 关联封面读取失败', error);
          runtime.showMessage('关联封面加载失败：' + (error.message || String(error)));
        }
      });
    }
    return coverCache.get(url);
  }

  const contentPush = description.methods.includes('lyrics.content.changed');
  let latestClock;
  function sameSource(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    const windows = value => /^[a-z]:[\\/]/i.test(value) || value.startsWith('\\\\');
    const normal = value => value.replaceAll('\\', '/').replace(/^\/\/\?\//, '').toLowerCase();
    return windows(a) && windows(b) && normal(a) === normal(b);
  }
  function receiveClock(state) {
    if (lifetime.signal.aborted || !Number.isFinite(state?.position) || typeof state?.isPlaying !== 'boolean') return;
    latestClock = state;
    if (!lastSnapshot || lastSnapshot.preview) return;
    if (state.currentPath && lastSnapshot.source && !sameSource(state.currentPath, lastSnapshot.source)) return;
    runtime.setPlayback(state);
  }

  function receiveContent(snapshot) {
    if (lifetime.signal.aborted || !snapshot || !Array.isArray(snapshot.lines)) return;
    if (!snapshot.preview && transition) {
      const merged = mergeTrackSnapshot(snapshot, transition, lastSnapshot, sameSource);
      if (!merged) return;
      snapshot = merged.snapshot;
      transition = merged.transition;
    }
    checkedEmptySource = snapshot.lines.length || snapshot.lyricsPending ? undefined : snapshot.source;
    const sameTrack = lastSnapshot && sameSource(lastSnapshot.source, snapshot.source);
    const keepClock = !snapshot.preview && sameTrack && lastSnapshot.isPlaying === snapshot.isPlaying
      && lastSnapshot.playbackSpeed === snapshot.playbackSpeed && lastSnapshot.duration === snapshot.duration;
    showSnapshot({ ...snapshot, keepClock });
    if (!snapshot.preview && !sameTrack && latestClock && sameSource(latestClock.currentPath, snapshot.source)) {
      runtime.setPlayback(latestClock);
    }
  }

  // Snapshots supply initial lyrics, edits and appearance. Switching tracks
  // always starts from the playback event, without waiting for this feed.
  let received = false;
  if (contentPush) {
    const subscription = await client.subscribe('lyrics.content.changed', snapshot => {
      received = true;
      receiveContent(snapshot);
    });
    if (lifetime.signal.aborted) { await subscription.close(); return; }
    stopLyrics = subscription.close;
    if (!received) receiveContent(subscription.initial);
  } else {
    const snapshot = await client.request('lyrics.snapshot', {}, { signal: lifetime.signal });
    if (lifetime.signal.aborted) return;
    receiveContent(snapshot);
    if (!snapshot.preview && snapshot.source && !snapshot.lines.length && description.methods.includes('lyrics.parse')) {
      void loadTrackLyrics(snapshot);
    }
  }

  if (!lastSnapshot?.preview && description.permissions.includes('services.subscribe')) {
    const namespace = 'mono.playback-host-service';
    const events = ['audioFrame', 'clockChanged', 'advanced'];
    let clockTopic = 'clockChanged';
    const mount = () => client.remote.$mount({ namespace, methods: ['readState'], events }, { signal: lifetime.signal });
    void mount().catch(error => {
      if (lifetime.signal.aborted || error.code !== 'PERMISSION_DENIED') throw error;
      events[1] = clockTopic = 'state';
      return mount();
    }).then(async playback => {
      const callbacks = {
        audioFrame: value => runtime.setAudioFrame(decodeAudioFrame(value)),
        clockChanged: receiveClock,
        state: receiveClock,
        advanced: value => { void onAdvanced(value); },
      };
      await Promise.all(events.map(async topic => {
        const subscription = await playback.$subscribe(topic, callbacks[topic]);
        if (lifetime.signal.aborted) { await subscription.close().catch(() => {}); return; }
        playbackSubscriptions.add(subscription);
        void subscription.done.catch(error => { if (!lifetime.signal.aborted) console.warn(error); });
      }));
      if (lifetime.signal.aborted) return;
      const before = latestClock;
      if (!before) {
        const state = await playback.readState({}, { signal: lifetime.signal });
        if (latestClock === before) callbacks[clockTopic](state);
      }
    }).catch(error => {
      if (!lifetime.signal.aborted) console.warn('MineRadio playback events unavailable', error);
    });
  }
}

void start().catch(error => {
  if (lifetime.signal.aborted) return;
  status.textContent = 'MineRadio 歌词加载失败';
  console.error(error);
  stop();
});
