import { onBeforeUnmount, onMounted, ref } from 'vue';
import { currentWindow, windowPlatform } from '../platform/window';

export function useLyricsFullscreen() {
  const isFullscreen = ref(false);
  let restoreMaximizedAfterFullscreen = false;

  async function updateFullscreenState() {
    if (!windowPlatform.capabilities.fullscreen) return;
    isFullscreen.value = await currentWindow.isFullscreen();
  }

  async function closeFullscreenIfNeeded() {
    if (!windowPlatform.capabilities.fullscreen || !isFullscreen.value) return;
    const appWindow = currentWindow;
    await appWindow.setFullscreen(false);
    isFullscreen.value = false;
    if (restoreMaximizedAfterFullscreen) {
      await appWindow.maximize();
      restoreMaximizedAfterFullscreen = false;
    }
  }

  async function toggleLyricsFullscreen() {
    if (!windowPlatform.capabilities.fullscreen) return;
    const appWindow = currentWindow;
    if (!windowPlatform.capabilities.nativeControls) {
      await appWindow.setFullscreen(!isFullscreen.value);
      isFullscreen.value = await appWindow.isFullscreen();
      return;
    }
    const currentlyFullscreen = await appWindow.isFullscreen();

    if (currentlyFullscreen) {
      await closeFullscreenIfNeeded();
      return;
    }

    restoreMaximizedAfterFullscreen = await appWindow.isMaximized();
    if (restoreMaximizedAfterFullscreen) {
      await appWindow.unmaximize();
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
    await appWindow.setFullscreen(true);
    isFullscreen.value = true;
  }

  const handleFullscreenChange = () => { void updateFullscreenState(); };
  onMounted(() => document.addEventListener('fullscreenchange', handleFullscreenChange));

  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', handleFullscreenChange);
    if (windowPlatform.capabilities.fullscreen && isFullscreen.value) {
      void currentWindow.setFullscreen(false).then(() => {
        if (restoreMaximizedAfterFullscreen) {
          return currentWindow.maximize();
        }
        return undefined;
      });
    }
  });

  return {
    closeFullscreenIfNeeded,
    isFullscreen,
    toggleLyricsFullscreen,
    updateFullscreenState,
  };
}
