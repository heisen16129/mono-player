import manifest from '../manifest.json';
import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { createPluginConfig } from '../../../src/plugins/plugin-config/client';
import { decodeAudioFrame } from '../../../src/plugins/playback/audioFrameCodec';
import { toLyrics } from './lyrics.mjs';
import './stage.css';

const status = document.querySelector('#mineradio-status');
const presets = manifest.configSchema.fields.preset.options.slice(0, 9).map(option => option.id);
const lifetime = new AbortController();
const connection = connectPageHost({ signal: lifetime.signal });
const requestFrame = requestAnimationFrame.bind(window);

let runtime;
let timer;
let lastSnapshot;
let lines;
let stopConfig;
let audioSubscription;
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
  clearTimeout(timer);
  stopConfig?.().catch(() => {});
  audioSubscription?.close().catch(() => {});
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

  if (description.permissions.includes('services.subscribe')) {
    void client.remote.$mount({
      namespace: 'mono.playback-host-service',
      methods: [],
      events: ['audioFrame'],
    }, { signal: lifetime.signal }).then(async playback => {
      const subscription = await playback.$subscribe('audioFrame', value => runtime.setAudioFrame(decodeAudioFrame(value)));
      void subscription.done.catch(error => { if (!lifetime.signal.aborted) console.warn(error); });
      if (lifetime.signal.aborted) await subscription.close();
      else audioSubscription = subscription;
    }).catch(error => {
      if (lifetime.signal.aborted) return;
      console.warn('MineRadio 音频帧订阅失败', error);
      runtime.showMessage('封面律动无法接收音频帧');
    });
  }

  const coverCache = new Map();
  let coverService;
  function associatedCover(url) {
    if (!coverCache.has(url)) {
      coverCache.set(url, null);
      const service = coverService ??= client.remote.$mount({ namespace: 'mono.artwork-host-service', methods: ['readRemote'] }, { signal: lifetime.signal });
      void service.then(api => api.readRemote({ url })).then(result => {
        if (!lifetime.signal.aborted) coverCache.set(url, result.url);
      }).catch(error => {
        if (!lifetime.signal.aborted) {
          console.warn('MineRadio 关联封面读取失败', error);
          runtime.showMessage('关联封面加载失败：' + (error.message || String(error)));
        }
      });
    }
    return coverCache.get(url);
  }

  async function refresh() {
    try {
      const snapshot = await client.request('lyrics.snapshot', {}, { signal: lifetime.signal });
      if (lifetime.signal.aborted) return;
      if (Number.isInteger(snapshot.variant) && snapshot.variant >= 0 && snapshot.variant < presets.length) {
        document.body.classList.add('mineradio-host-settings');
        if (variant !== snapshot.variant) {
          variant = snapshot.variant;
          applySettings();
        }
      }
      const key = JSON.stringify(snapshot.lines);
      if (key !== lines || !lastSnapshot) snapshot.lyrics = toLyrics(snapshot.lines);
      else snapshot.lyrics = lastSnapshot.lyrics;
      if (snapshot.associatedArtwork) snapshot.cover = associatedCover(snapshot.associatedArtwork);
      runtime.update(snapshot);
      lines = key;
      lastSnapshot = snapshot;
      status.textContent = snapshot.lyrics.lines.length ? '' : '暂无歌词';
    } catch (error) {
      if (lifetime.signal.aborted) return;
      if (!lastSnapshot) status.textContent = '暂时无法读取歌词';
      console.warn(error);
    } finally {
      if (!lifetime.signal.aborted) timer = setTimeout(refresh, 350);
    }
  }
  await refresh();
}

void start().catch(error => {
  if (lifetime.signal.aborted) return;
  status.textContent = 'MineRadio 歌词加载失败';
  console.error(error);
  stop();
});
