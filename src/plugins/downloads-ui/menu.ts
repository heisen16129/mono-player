import type { DownloadItemContextMenuState } from './types/downloadManager';
export function createDownloadMenu() {
  let snapshot: DownloadItemContextMenuState | null = null;
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  return { getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    open(value: DownloadItemContextMenuState) { snapshot = value; publish(); },
    close() { if (snapshot) { snapshot = null; publish(); } },
    dispose() { snapshot = null; publish(); listeners.clear(); },
  };
}
export type DownloadMenuService = ReturnType<typeof createDownloadMenu>;
declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.downloads.page': DownloadMenuService & { openPage(): ReturnType<typeof import('../navigation/open').openPluginPage> } } }
