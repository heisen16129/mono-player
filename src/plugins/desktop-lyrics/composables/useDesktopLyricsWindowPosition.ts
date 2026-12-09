import { hostClient } from '../../../platform/host/index';
import { currentWindow } from '../../../platform/window/index';
import { usePluginContext } from '../../remote-client/vue';

export function useDesktopLyricsWindowPosition() {
  const ctx = usePluginContext();
  let savePositionTimer = 0;

  async function saveCurrentWindowPosition() {
    if (!hostClient.capabilities.nativeWindows) return;
    const position = await currentWindow.outerPosition();
    await ctx.remote['mono.settings-host-service'].update({ namespace:'mono.desktop-lyrics.position',patch: {
      x: position.x,
      y: position.y,
    } });
  }

  function clearScheduledPositionSave() {
    if (!savePositionTimer) return;
    window.clearTimeout(savePositionTimer);
    savePositionTimer = 0;
  }

  function scheduleSaveWindowPosition() {
    clearScheduledPositionSave();
    savePositionTimer = window.setTimeout(() => {
      savePositionTimer = 0;
      void saveCurrentWindowPosition();
    }, 240);
  }

  return {
    clearScheduledPositionSave,
    saveCurrentWindowPosition,
    scheduleSaveWindowPosition,
  };
}
