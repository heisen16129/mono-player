import type {CoreDownloads} from '../../packages/plugin-contracts/src/downloads';
import type { Ref } from 'vue';
import { useAppEventListeners } from './useAppEventListeners';
import { useExternalPlaybackActions } from './useExternalPlaybackActions';
import type { DownloadQueueEvent } from '../../packages/plugin-contracts/src/downloads';
import type { RustQueueSnapshot } from '../services/playerBackend';

interface UseExternalPlaybackEventBridgeOptions {
  downloads:Readonly<Ref<CoreDownloads | undefined>>;
  downloadsService:()=>Promise<CoreDownloads>;
  loadDownloadItems:()=>Promise<void>;
  broadcastCurrentDesktopLyricsState: () => Promise<void> | void;
  handleDownloadQueueEvent: (event: DownloadQueueEvent) => void;
  handleRustQueueSnapshot: (snapshot: RustQueueSnapshot,restoreCurrent?:boolean) => void;
  openSettingsView: () => void;
}

export function useExternalPlaybackEventBridge({
  downloads,
  downloadsService,
  loadDownloadItems,
  broadcastCurrentDesktopLyricsState,
  handleDownloadQueueEvent,
  handleRustQueueSnapshot,
  openSettingsView,
}: UseExternalPlaybackEventBridgeOptions) {
  const {
    handleDesktopLyricsAction,
    handleTrayMenuAction,
  } = useExternalPlaybackActions({
    onQueue:handleRustQueueSnapshot,
    openSettingsView,
  });

  const appEventListeners = useAppEventListeners({
    downloads,
    downloadsService,
    onDesktopLyricsAction: handleDesktopLyricsAction,
    onDesktopLyricsReady: () => broadcastCurrentDesktopLyricsState(),
    onDownloadEvent: handleDownloadQueueEvent,
    onDownloadsReady:loadDownloadItems,
    onRustQueueSnapshot: handleRustQueueSnapshot,
  });

  return {
    handleTrayMenuAction,
    ...appEventListeners,
  };
}
