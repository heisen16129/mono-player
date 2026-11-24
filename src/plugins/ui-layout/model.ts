import type { LayoutService, LayoutSnapshot } from '../../../packages/plugin-contracts/src/ui-layout';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';

export function createLayoutService(slots: SlotRegistry, desktop: Pick<LayoutService, 'hideToTray' | 'exitApp'>): LayoutService & { dispose(): void } {
  let snapshot: LayoutSnapshot = Object.freeze({ panelId: null, props: Object.freeze({}), sidebarCollapsed: false });
  let active = true;
  const listeners = new Set<() => void>();
  function publish(next: LayoutSnapshot) {
    if (!active) throw new Error('Layout service has stopped');
    snapshot = Object.freeze(next);
    for (const listener of [...listeners]) listener();
  }
  const service = {
    ...desktop,
    selectPanel(id: string | null, props = {}) {
      if (!active) throw new Error('Layout service has stopped');
      if (id !== null && !slots.has('main.page', id)) throw new Error(`Panel is unavailable: ${id}`);
      if (id === null && snapshot.panelId === null) return;
      publish({ ...snapshot, panelId: id, props: Object.freeze({ ...props }) });
    },
    setSidebarCollapsed(collapsed: boolean) {
      if (!active) throw new Error('Layout service has stopped');
      if (snapshot.sidebarCollapsed !== collapsed) publish({ ...snapshot, sidebarCollapsed: collapsed });
    },
    toggleSidebar() { service.setSidebarCollapsed(!snapshot.sidebarCollapsed); },
    updateViewport(width: number) {
      if (!active) throw new Error('Layout service has stopped');
      if (width < 1220) service.setSidebarCollapsed(true);
      else if (width > 1320) service.setSidebarCollapsed(false);
    },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      if (!active) throw new Error('Layout service has stopped');
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() { if (!active) return; active = false; stop(); listeners.clear(); },
  };
  const stop = slots.subscribe(() => {
    if (snapshot.panelId !== null && !slots.has('main.page', snapshot.panelId)) service.selectPanel(null);
  });
  return service;
}
