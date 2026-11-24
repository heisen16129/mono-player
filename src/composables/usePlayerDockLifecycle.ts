import { watch } from 'vue';

interface PlayerDockLifecycleOptions {
  getSeekRequestId: () => number;
  getSeekTime: () => number;
  seekPlaybackTo: (time: number) => void;
}

export function usePlayerDockLifecycle(options: PlayerDockLifecycleOptions) {
  watch(
    options.getSeekRequestId,
    () => options.seekPlaybackTo(options.getSeekTime()),
    { flush: 'post' },
  );

}
