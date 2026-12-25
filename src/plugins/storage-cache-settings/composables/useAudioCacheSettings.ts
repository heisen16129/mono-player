import { computed, onScopeDispose } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import { createPanelSnapshot } from '../../ui-settings/panelSnapshot';
import type { PlaybackCacheStatus, PlaybackCacheCleanup } from '../../../../packages/plugin-contracts/src/playback';
import type { RemoteNamespace } from '../../../../packages/plugin-contracts/src/remote-client';
import { getErrorMessage } from '../../../utils/error';

export type CacheRemote = RemoteNamespace<'cacheStatus' | 'clearCache' | 'getCacheDirectory' | 'setCacheDirectory', 'cacheChanged'>;

export function createCachePanelState(ctx: Context, remote: CacheRemote) {
  const status = createPanelSnapshot<PlaybackCacheStatus>(ctx, 'system', {
    id: 'mono.storage-cache-settings',
    load: () => remote.cacheStatus<PlaybackCacheStatus>({}),
    async subscribe(change, disconnected) {
      const sub = await remote.$subscribe('cacheChanged', () => change());
      void sub.done.catch(disconnected);
      return () => sub.close();
    },
  });
  return { status };
}

export type CachePanelState = ReturnType<typeof createCachePanelState>;

export function useAudioCacheSettings(remote: CacheRemote, state: CachePanelState, notify: (message: string, variant: 'success' | 'error') => void) {
  const { status } = state;
  const cacheStatus = computed(() => status.value.value ?? { files: 0, bytes: 0, path: '', directories: [] });
  const cacheUsedLabel = computed(() => status.value.value ? `${(cacheStatus.value.bytes / 1024 / 1024).toFixed(1)} MB` : '—');
  let active = true;
  const report = (error: unknown) => { if (active) notify(getErrorMessage(error), 'error'); };
  onScopeDispose(() => { active = false; });

  async function clearAudioCache() {
    try {
      const result = await remote.clearCache<PlaybackCacheCleanup>({});
      if (active) notify(`已清理 ${result.removedFiles} 个文件，释放 ${(result.removedBytes / 1024 / 1024).toFixed(1)} MB`, 'success');
    } catch (error) { report(error); }
  }
  return {
    cacheStatus, cacheUsedLabel, cacheError: status.error, cacheSnapshot: status.value, clearAudioCache,
  };
}
