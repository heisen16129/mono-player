import type { CoreDownloads, DownloadSnapshot, DownloadQueueEvent } from '../../../packages/plugin-contracts/src/downloads';

export interface DownloadStateController {
  getSnapshot(): DownloadSnapshot;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<DownloadSnapshot>;
}
export function createDownloadState(backend: CoreDownloads, notify: (message: string, variant?: 'success' | 'error') => void) {
  let active = true, stop: (() => void) | undefined;
  let snapshot: DownloadSnapshot = { downloaded: [], downloading: [], downloadedKeys: [], pendingKeys: [] };
  let pending: Promise<DownloadSnapshot> | undefined;
  let refreshAgain = false;
  const listeners = new Set<() => void>(), terminal = new Set<string>();
  const progressDuringRefresh = new Map<string, number>();
  function publish(result: DownloadSnapshot) {
    snapshot = result;
    for (const listener of [...listeners]) listener();
  }
  const refresh = (): Promise<DownloadSnapshot> => {
    refreshAgain = true;
    if (pending) return pending;
    pending = (async () => {
      do {
        refreshAgain = false;
        if (!active) return snapshot;
        const result = await backend.snapshot();
        if (active && !progressDuringRefresh.size) {
          publish(result);
        } else if (active) {
          const downloading = result.downloading.map(item => {
            const progress = progressDuringRefresh.get(item.id);
            return progress !== undefined && (item.status === 'queued' || item.status === 'resolving'
              || (item.status === 'downloading' && progress > item.progress))
              ? { ...item, status: 'downloading' as const, progress }
              : item;
          });
          progressDuringRefresh.clear();
          publish(downloading.some((item, index) => item !== result.downloading[index])
            ? { ...result, downloading } : result);
        }
      } while (active && refreshAgain);
      return snapshot;
    })().finally(() => { progressDuringRefresh.clear(); pending = undefined; });
    return pending;
  };
  async function receive(event: DownloadQueueEvent) {
    if (!active) return;
    try {
      if (event.status === 'downloading') {
        const index = snapshot.downloading.findIndex(item => item.id === event.taskId);
        const item = snapshot.downloading[index];
        const alreadyPending = progressDuringRefresh.has(event.taskId);
        if (pending) progressDuringRefresh.set(event.taskId, event.progress);
        if (item?.status === 'downloading' || item?.status === 'queued' || item?.status === 'resolving') {
          if (item.status !== 'downloading' || item.progress !== event.progress) {
            const downloading = [...snapshot.downloading];
            downloading[index] = { ...item, status: 'downloading', progress: event.progress };
            publish({ ...snapshot, downloading });
          }
          terminal.delete(event.taskId);
          return;
        }
        if (alreadyPending) return;
      } else {
        progressDuringRefresh.delete(event.taskId);
      }
      const result = await refresh();
      if (!active) return;
      const item = [...result.downloaded, ...result.downloading].find(item => item.id === event.taskId);
      if (!item || item.status !== event.status) return;
      if (event.status !== 'downloaded' && event.status !== 'failed') { terminal.delete(event.taskId); return; }
      if (terminal.has(event.taskId)) return;
      terminal.add(event.taskId);
      if (event.status === 'downloaded') notify(`下载完成：${item.title}`, 'success');
      else notify(`${item.title} 下载失败：${item.error ?? '下载失败'}`, 'error');
    } catch (error) { if (active) console.warn('Download snapshot is unavailable', error); }
  }
  return {
    controller: { getSnapshot: () => snapshot, refresh, subscribe(listener: () => void) {
      if (!active) throw new Error('Downloads state has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    } } satisfies DownloadStateController,
    async initialize() {
      const unlisten = await backend.onEvent(event => { void receive(event); });
      if (!active) { unlisten(); return; }
      stop = unlisten;
      await refresh();
    },
    dispose() { active = false; stop?.(); listeners.clear(); terminal.clear(); },
  };
}
