import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { LibraryPanelService, LibraryPanelSnapshot } from '../../../../packages/plugin-contracts/src/ui-layout';

/** View bindings only; the layout plugin owns persistence, gestures and frames. */
export function useLibraryPanelResize(service: ShallowRef<LibraryPanelService | undefined>, resolveService: () => Promise<LibraryPanelService>) {
  const snapshot = shallowRef<LibraryPanelSnapshot>();
  const hydration = new WeakMap<LibraryPanelService, Promise<void>>();
  let active = true, requested = false;
  let releaseGesture: (() => void) | undefined;
  function hydrate(panel: LibraryPanelService) {
    let pending = hydration.get(panel);
    if (!pending) {
      pending = panel.loadLibraryPanelWidth(); hydration.set(panel, pending);
      void pending.catch(() => hydration.delete(panel));
    }
    return pending;
  }
  const stop = watch(service, (panel, _previous, cleanup) => {
    releaseGesture?.(); releaseGesture = undefined;
    snapshot.value = panel?.getSnapshot();
    if (panel) {
      cleanup(panel.subscribe(() => { snapshot.value = panel.getSnapshot(); }));
      if (requested) void hydrate(panel).catch(error => {
        if (active && service.value === panel) console.warn('Layout width could not be restored', error);
      });
    }
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { active = false; releaseGesture?.(); stop(); });
  const displayedWidth = computed(() => snapshot.value?.displayedWidth ?? 260);
  return {
    appGridStyle: computed(() => ({ '--library-width': `${displayedWidth.value}px`, '--library-panel-visibility': displayedWidth.value === 0 ? 'hidden' : 'visible' })),
    isResizingLibraryPanel: computed(() => snapshot.value?.resizing ?? false),
    async loadLibraryPanelWidth() {
      if (!active) return;
      requested = true; await resolveService();
      if (active && service.value) await hydrate(service.value);
    },
    startLibraryPanelResize(event: PointerEvent) { if (active) releaseGesture = service.value?.startLibraryPanelResize(event); },
  };
}
