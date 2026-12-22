import type { MainWindowActions } from '../actions';
import { closeRecoveryWindow } from '../close';
import { onMounted, onScopeDispose, ref } from 'vue';
import { mainWindow } from '../../../platform/mainWindow';

export function useWindowControls(startupFailed: () => boolean, actions?: MainWindowActions) {
  const window = actions ?? mainWindow;
  const isMaximized = ref(false);
  let active = true, revision = 0;
  async function updateMaximizedState() {
    if (!active || !mainWindow.isAvailable()) return;
    const epoch = ++revision, maximized = await window.isMaximized();
    if (active && epoch === revision) isMaximized.value = maximized;
  }
  async function minimizeWindow() {
    if (active && mainWindow.isAvailable()) await window.minimize();
  }
  async function toggleMaximizeWindow() {
    if (!active || !mainWindow.isAvailable()) return;
    const epoch = ++revision;
    await window.toggleMaximize();
    if (!active || epoch !== revision) return;
    const maximized = await window.isMaximized();
    if (active && epoch === revision) isMaximized.value = maximized;
  }
  function closeWindow() { if (active && mainWindow.isAvailable()) return actions ? actions.close() : closeRecoveryWindow(startupFailed()); }
  onMounted(updateMaximizedState);
  onScopeDispose(() => { active = false; revision++; });
  return { isMaximized, minimizeWindow, toggleMaximizeWindow, closeWindow };
}
