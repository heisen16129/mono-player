import { onScopeDispose } from 'vue';
import { mainWindow } from '../platform/mainWindow';
import { shouldSkipWindowDrag } from '../plugin-host/ui/windowDrag';

export function useWindowDrag() {
  let starting = false;
  let active = true;
  onScopeDispose(() => { active = false; });
  async function startWindowDrag(event: MouseEvent, fromTitleBar = false) {
    if (!active || event.defaultPrevented || starting || !mainWindow.isAvailable() || event.button !== 0 || (!fromTitleBar && event.clientY > 64) || shouldSkipWindowDrag(event.target)) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();
    starting = true;
    try {
      await mainWindow.startDragging();
      return true;
    } catch (error) {
      console.warn('[Window drag]', error);
      return false;
    } finally {
      starting = false;
    }
  }

  return {
    startWindowDrag,
  };
}
