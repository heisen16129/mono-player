import { onScopeDispose, shallowRef, watch } from 'vue';
import type { PlaybackModeController } from '../playback-queue/mode';
import type { PlaybackMode } from '../../../packages/plugin-contracts/src/playback';

export function usePlaybackMode(service: () => Pick<PlaybackModeController, 'getSnapshot' | 'subscribe'>) {
  const mode = shallowRef<PlaybackMode | null>(null);
  const stop = watch(service, (current, _, cleanup) => {
    mode.value = current.getSnapshot();
    cleanup(current.subscribe(() => { mode.value = current.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  return mode;
}
export function playbackModeLabel(mode: PlaybackMode | null, locale: string) {
  const english = locale === 'en-US';
  if (mode === 'shuffle') return english ? 'Shuffle' : '随机播放';
  if (mode === 'repeat') return english ? 'Repeat' : '循环播放';
  return english ? 'Single track' : '单曲循环';
}
