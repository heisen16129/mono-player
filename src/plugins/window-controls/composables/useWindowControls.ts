import { onMounted, onScopeDispose, ref } from 'vue';
import { mainWindow } from '../../../services/mainWindow';

export function useWindowControls(requestClose: () => void) {
  const isMaximized = ref(false);
  let active = true, revision = 0;
  async function updateMaximizedState() {
    if (!active || !mainWindow.isAvailable()) return;
    const epoch = ++revision, maximized = await mainWindow.isMaximized();
    if (active && epoch === revision) isMaximized.value = maximized;
  }
  async function minimizeWindow() {
    if (active && mainWindow.isAvailable()) await mainWindow.minimize();
  }
  async function toggleMaximizeWindow() {
    if (!active || !mainWindow.isAvailable()) return;
    const epoch = ++revision;
    await mainWindow.toggleMaximize();
    if (!active || epoch !== revision) return;
    const maximized = await mainWindow.isMaximized();
    if (active && epoch === revision) isMaximized.value = maximized;
  }
  function closeWindow() { if (active && mainWindow.isAvailable()) requestClose(); }
  onMounted(updateMaximizedState);
  onScopeDispose(() => { active = false; revision++; });
  return { isMaximized, minimizeWindow, toggleMaximizeWindow, closeWindow };
}
