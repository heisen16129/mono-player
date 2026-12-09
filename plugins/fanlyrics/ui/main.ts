import './page.css';
import { mountFanStage, type Options } from './stage';
import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { createPluginConfig } from '../../../src/plugins/plugin-config/client';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

const root = document.querySelector<HTMLElement>('#app')!;
root.style.height = '100%';
let seek: ((seconds: number) => void) | undefined;
const stage = mountFanStage(root, seconds => seek?.(seconds));

async function start() {
  const client = await connectPageHost();
  const events = new AbortController();
  let timer = 0;

  function stop() {
    if (events.signal.aborted) return;
    events.abort();
    clearTimeout(timer);
    stage.destroy();
    client.close();
  }

  client.onClose?.(stop);
  window.addEventListener('pagehide', stop, { once: true, signal: events.signal });
  void client.remote.$mount({ namespace: 'mono.playback-host-service', methods: ['seek'] }).then(playback => {
    seek = seconds => { void playback.seek({ seconds }).catch(console.warn); };
  }).catch(() => {});
  void createPluginConfig(client).watch<Options>(config => {
    if (!events.signal.aborted) stage.configureOptions(config.value);
  }).catch(console.warn);

  async function refresh() {
    try {
      const next = await client.request<LyricsStyleSnapshot>('lyrics.snapshot', {});
      if (!events.signal.aborted) stage.update(next);
    } catch {
      if (!events.signal.aborted) stage.status('暂时无法读取歌词');
    } finally {
      if (!events.signal.aborted) timer = window.setTimeout(refresh, 450);
    }
  }

  void refresh();
}

stage.status('正在读取歌词…');
void start().catch(error => {
  stage.status('无法连接 Mono 歌词页');
  console.warn(error);
});
