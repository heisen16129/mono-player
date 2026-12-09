import { computed, onScopeDispose, shallowRef } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import { createPanelSnapshot } from '../../ui-settings/panelSnapshot';
import { useFileSelection } from '../../storage-files/vue';
import type { PlaybackCacheStatus, PlaybackCacheCleanup } from '../../../../packages/plugin-contracts/src/playback';
import type { RemoteNamespace } from '../../../../packages/plugin-contracts/src/remote-client';
import { getErrorMessage } from '../../../utils/error';

export type CacheRemote = RemoteNamespace<'getCacheDirectory' | 'setCacheDirectory' | 'cacheStatus' | 'clearCache', 'cacheChanged'>;
interface CacheDirectory { path: string; defaultPath: string; systemTempPath: string }

export function createCachePanelState(ctx: Context, remote: CacheRemote) {
  const directory = shallowRef<CacheDirectory>();
  const status = createPanelSnapshot<PlaybackCacheStatus>(ctx, 'playback', {
    id: 'mono.storage-cache-settings',
    async load() {
      directory.value = await remote.getCacheDirectory<CacheDirectory>({});
      return remote.cacheStatus({});
    },
    async subscribe(change, disconnected) {
      const sub = await remote.$subscribe('cacheChanged', () => change());
      void sub.done.catch(disconnected);
      return () => sub.close();
    },
  });
  let pending = Promise.resolve();
  function setDirectory(path: string) {
    const operation = pending.then(async () => {
      directory.value = await remote.setCacheDirectory<CacheDirectory>({ path });
      status.invalidate();
    });
    pending = operation.catch(() => {});
    return operation;
  }
  return { directory, status, setDirectory };
}

export type CachePanelState = ReturnType<typeof createCachePanelState>;

export function useAudioCacheSettings(remote: CacheRemote, state: CachePanelState, notify: (message: string, variant: 'success' | 'error') => void) {
  const { selectFolders } = useFileSelection();
  const { directory, status } = state;
  const cacheStatus = computed(() => status.value.value ?? { files: 0, bytes: 0, path: '', directories: [] });
  const cacheUsedLabel = computed(() => status.value.value ? `${(cacheStatus.value.bytes / 1024 / 1024).toFixed(1)} MB` : '—');
  let active = true, selection = 0;
  const report = (error: unknown) => { if (active) notify(getErrorMessage(error), 'error'); };
  onScopeDispose(() => { active = false; });

  function setAudioCacheDir(path: string) {
    selection++;
    if (active) void state.setDirectory(path).catch(report);
  }
  async function chooseAudioCacheDir() {
    const request = ++selection;
    try {
      const selected = (await selectFolders({ multiple: false, title: '选择缓存目录' }))?.[0];
      if (active && request === selection && typeof selected === 'string') setAudioCacheDir(selected);
    } catch (error) { if (request === selection) report(error); }
  }
  async function clearAudioCache() {
    try {
      const result = await remote.clearCache<PlaybackCacheCleanup>({});
      if (active) notify(`已清理 ${result.removedFiles} 个文件，释放 ${(result.removedBytes / 1024 / 1024).toFixed(1)} MB`, 'success');
    } catch (error) { report(error); }
  }
  return {
    cacheStatus, cacheUsedLabel, directory, cachePending: status.loading, cacheError: status.error, cacheSnapshot: status.value, setAudioCacheDir, chooseAudioCacheDir, clearAudioCache,
    useDefaultCacheDir: () => setAudioCacheDir(''),
    useSystemTempCacheDir: () => { if (directory.value) setAudioCacheDir(directory.value.systemTempPath); },
  };
}
