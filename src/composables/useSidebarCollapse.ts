import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { LayoutService, LayoutSnapshot } from '../../packages/plugin-contracts/src/ui-layout';

/** Compatibility refs; the layout plugin owns both state and viewport listeners. */
export function useSidebarCollapse(service: ShallowRef<LayoutService | undefined>) {
  const snapshot = shallowRef<LayoutSnapshot>();
  let active = true;
  const stop = watch(service, (layout, _previous, cleanup) => {
    snapshot.value = layout?.getSnapshot();
    if (layout) cleanup(layout.subscribe(() => { snapshot.value = layout.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { active = false; stop(); });
  const isSidebarCollapsed = computed({
    get: () => snapshot.value?.sidebarCollapsed ?? false,
    set: (collapsed: boolean) => { if (active) service.value?.setSidebarCollapsed(collapsed); },
  });
  return { isSidebarCollapsed };
}
