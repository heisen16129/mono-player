import { hostClient } from '../platform/host';
import { mainWindow } from '../services/mainWindow';
import { onBeforeUnmount, onMounted } from 'vue';
import { useApplicationGatewayEvent } from './useApplicationGatewayEvent';
import type { RemoteContext } from '../plugins/remote-client/service';
import { currentWindow } from '../platform/window';
import type { ShallowRef } from 'vue';
import type { LayoutService } from '../../packages/plugin-contracts/src/ui-layout';
import type { usePlayerStore } from '../stores/player';


type PlayerStore = ReturnType<typeof usePlayerStore>;

interface TrayIntegrationOptions {
  context: ShallowRef<RemoteContext | undefined>;
  startupFailed: () => boolean;
  layout: ShallowRef<LayoutService | undefined>;
  handleTrayMenuAction: (action: string) => void | Promise<void>;
  player: PlayerStore;
}

export function useTrayIntegration({
  layout,
  context,
  startupFailed,
  handleTrayMenuAction,
  player,
}: TrayIntegrationOptions) {
  let unlistenCloseRequested: (() => void) | null = null;
  let disposed = false;
  const stopTray = useApplicationGatewayEvent<string>(context, 'trayActionRequested', action => {
    if (!disposed) return handleTrayMenuAction(action);
  });

  async function handleAppCloseRequest() {
    if (disposed || !hostClient.capabilities.nativeWindows) return;
    if (startupFailed()) { await mainWindow.destroy(); return; }
    const service=layout.value;
    if (!service) { await mainWindow.close(); return; }

    if (player.settings.closeAction === 'tray') {
      await service.hideToTray();
      return;
    }

    await service.exitApp();
  }

  onMounted(async () => {
    if (!hostClient.capabilities.nativeWindows) return;

    const stopClose = await currentWindow.onCloseRequested(async (event) => {
      if (disposed || (!layout.value && !startupFailed())) return;
      event.preventDefault();
      await handleAppCloseRequest();
    });
    if (disposed) { stopClose(); return; }
    unlistenCloseRequested = stopClose;


  });

  onBeforeUnmount(() => {
    disposed = true;
    unlistenCloseRequested?.();
    unlistenCloseRequested = null;
    stopTray();
  });

  return {
    handleAppCloseRequest,
  };
}
