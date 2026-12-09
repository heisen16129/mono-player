import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { createPluginConfig } from '../../../src/plugins/plugin-config/client';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';
import manifest from '../manifest.json';

type Fields = typeof manifest.configSchema.fields;
type Values = { [Key in keyof Fields]: Fields[Key]['default'] };
const defaults = Object.fromEntries(Object.entries(manifest.configSchema.fields).map(([key, field]) => [key, field.default])) as Values;

export function useLyricsStage() {
  const snapshot = shallowRef<LyricsStyleSnapshot>();
  const config = shallowRef(defaults);
  const sampledAt = ref(0);
  const now = ref(0);
  const status = ref('正在读取歌词…');
  const seek = shallowRef<(seconds: number) => void>();
  const time = computed(() => {
    const state = snapshot.value;
    if (!state) return 0;
    const elapsed = state.isPlaying ? Math.max(0, now.value - sampledAt.value) / 1000 : 0;
    return Math.min(state.currentTime + elapsed, state.duration ?? Infinity) + state.lyricTimeOffset;
  });
  let open = true, timer = 0, frame = 0;
  let close: (() => void) | undefined;
  function stop() { open = false; window.clearTimeout(timer); cancelAnimationFrame(frame); }
  onScopeDispose(() => { stop(); close?.(); });
  onMounted(() => {
    const tick = (timestamp: number) => { now.value = timestamp; if (open) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    void connectPageHost().then(client => {
      if (!open) { client.close(); return; }
      close = client.close;
      client.onClose?.(stop);
      void createPluginConfig(client).watch<Values>(value => { config.value = { ...defaults, ...value.value }; }).catch(() => {});
      void client.remote.$mount({ namespace: 'mono.playback-host-service', methods: ['seek'] }).then(playback => {
        seek.value = seconds => { void playback.seek({ seconds }).catch(() => {}); };
      }).catch(() => {});
      async function refresh() {
        try {
          const next = await client.request<LyricsStyleSnapshot>('lyrics.snapshot', {});
          if (!open) return;
          sampledAt.value = performance.now();
          snapshot.value = next;
          status.value = next.lines.length ? '' : '暂无歌词';
        } catch {
          if (open) status.value = '暂时无法读取歌词';
        } finally {
          if (open) timer = window.setTimeout(refresh, 450);
        }
      }
      void refresh();
    }).catch(() => { status.value = '无法连接 Mono 歌词页'; });
  });
  return { snapshot, config, time, status, seek };
}
