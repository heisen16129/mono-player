import { shallowReactive } from 'vue';
import type { CoreDownloads, DownloadSnapshot, DownloadQueueEvent } from '../../../../packages/plugin-contracts/src/downloads';

export interface DownloadStateController {
  getSnapshot(): DownloadSnapshot;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<DownloadSnapshot>;
  openList(): () => void;
  watchStatus(key: string): void;
  status(key: string): string | undefined;
}
export function createDownloadState(backend: CoreDownloads, notify: (message: string, variant?: 'success' | 'error') => void) {
  let active = true, stop: (() => void) | undefined;
  let snapshot: DownloadSnapshot = { downloaded: [], downloading: [], downloadedKeys: [], pendingKeys: [] };
  let pending: Promise<DownloadSnapshot> | undefined;
  let refreshAgain = false;
  let openLists = 0;
  const statuses = shallowReactive(new Map<string, string | undefined>());
  const queuedKeys = new Set<string>();
  function watchStatus(key: string) {
    if (!active || statuses.has(key) || queuedKeys.has(key)) return;
    queuedKeys.add(key);
    if (queuedKeys.size === 1) queueMicrotask(() => {
      const keys = [...queuedKeys];
      queuedKeys.clear();
      for (let offset = 0; active && offset < keys.length; offset += 200) {
        const batch = keys.slice(offset, offset + 200);
        for (const key of batch) statuses.set(key, undefined);
        void backend.statuses(batch).then(result => {
          if (!active) return;
          for (const key of batch) if (statuses.get(key) === undefined) statuses.set(key, result[key] ?? '');
        }).catch(error => {
          if (!active) return;
          for (const key of batch) if (statuses.get(key) === undefined) statuses.delete(key);
          console.warn('Download statuses are unavailable', error);
        });
      }
    });
  }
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
    if (statuses.has(event.taskId) || queuedKeys.has(event.taskId)) {
      statuses.set(event.taskId, event.status);
      queuedKeys.delete(event.taskId);
    }
    if (event.status === 'downloaded' || event.status === 'failed') {
      if (!terminal.has(event.taskId)) {
        terminal.add(event.taskId);
        const title = event.title ?? [...snapshot.downloaded, ...snapshot.downloading].find(item => item.id === event.taskId)?.title;
        notify(event.status === 'downloaded'
          ? (title ? `下载完成：${title}` : '下载完成')
          : `${title ? title + ' ' : ''}下载失败${event.error ? '：' + event.error : ''}`,
          event.status === 'downloaded' ? 'success' : 'error');
      }
    } else {
      terminal.delete(event.taskId);
    }
    if (!openLists) return;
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
      await refresh();
    } catch (error) { if (active) console.warn('Download snapshot is unavailable', error); }
  }
  return {
    refreshIfOpen: () => openLists ? refresh() : Promise.resolve(snapshot),
    controller: {
      getSnapshot: () => snapshot, refresh, watchStatus, status: key => statuses.get(key),
      openList() {
        openLists++;
        void refresh().catch(error => { if (active) console.warn('Download snapshot is unavailable', error); });
        return () => { openLists--; };
      },
      subscribe(listener: () => void) {
      if (!active) throw new Error('Downloads state has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    } } satisfies DownloadStateController,
    async initialize() {
      const unlisten = await backend.onEvent(event => { void receive(event); });
      if (!active) { unlisten(); return; }
      stop = unlisten;
    },
    dispose() { active = false; stop?.(); listeners.clear(); terminal.clear(); },
  };
}
