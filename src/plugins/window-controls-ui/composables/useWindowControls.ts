import { useLayoutService } from '../../../plugin-host/ui/context';
import { usePlayerStore } from '../../../stores/player';
import { requestWindowClose } from '../close';
import { onMounted, onScopeDispose, ref } from 'vue';
import { mainWindow } from '../../../platform/mainWindow';

export function useWindowControls(startupFailed: () => boolean) {
  const layout = useLayoutService(), player = usePlayerStore();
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
  function closeWindow() { if (active && mainWindow.isAvailable()) return requestWindowClose(layout.value, player.settings.closeAction, startupFailed()); }
  onMounted(updateMaximizedState);
  onScopeDispose(() => { active = false; revision++; });
  return { isMaximized, minimizeWindow, toggleMaximizeWindow, closeWindow };
}
