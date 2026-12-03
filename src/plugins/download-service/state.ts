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
  const refresh = (): Promise<DownloadSnapshot> => {
    refreshAgain = true;
    if (pending) return pending;
    pending = (async () => {
      do {
        refreshAgain = false;
        if (!active) return snapshot;
        const result = await backend.snapshot();
        if (active) { snapshot = result; for (const listener of [...listeners]) listener(); }
      } while (active && refreshAgain);
      return snapshot;
    })().finally(() => { pending = undefined; });
    return pending;
  };
  async function receive(event: DownloadQueueEvent) {
    try {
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
