import { onScopeDispose, watch, type Ref } from 'vue';
import type { Track } from '../types/music';
import type { LyricsPresentation } from '../../packages/plugin-contracts/src/lyrics-presentation';

interface UseLyricsRendererPreloadOptions {
  activeTrack: Readonly<Ref<Track | null | undefined>>;
  hasMountedLyrics: Readonly<Ref<boolean>>;
  hydrateRendererSettings: () => Promise<void>;
  isAppReady: Readonly<Ref<boolean>>;
  presentation: Readonly<Ref<LyricsPresentation | undefined>>;
  mountLyrics: () => void;
}

const PRELOAD_DELAY_MS = 400;

export function useLyricsRendererPreload(options: UseLyricsRendererPreloadOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = true, generation = 0;
  function clearTimer() { if (timer !== undefined) clearTimeout(timer); timer = undefined; }
  const stop = watch([options.isAppReady, options.activeTrack, options.hasMountedLyrics, options.presentation], () => {
    const epoch = ++generation, provider = options.presentation.value;
    clearTimer();
    const current = () => active && epoch === generation && !!provider && options.presentation.value === provider
      && options.isAppReady.value && !!options.activeTrack.value && !options.hasMountedLyrics.value;
    if (!current()) return;
    void (async () => {
      try { await options.hydrateRendererSettings(); }
      catch (error) { if (current()) console.warn('[LyricsRenderer] preload settings hydration failed', error); }
      if (!current()) return;
      timer = setTimeout(() => { timer = undefined; if (current()) options.mountLyrics(); }, PRELOAD_DELAY_MS);
    })();
  }, { immediate: true });
  onScopeDispose(() => { active = false; generation++; clearTimer(); stop(); });
}
