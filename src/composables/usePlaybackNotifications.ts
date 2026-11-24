import { resolveLocale } from '../i18n';
import { getErrorMessage } from '../utils/error';
import type { Locale } from '../types/music';
import type { NotificationVariant } from '../../packages/plugin-contracts/src/notifications';

interface PlaybackNotificationsOptions {
  getLocale: () => Locale;
  onPlaybackError: (message: string) => void;
  onNotify: (message: string, variant: NotificationVariant) => void;
}

export function usePlaybackNotifications(options: PlaybackNotificationsOptions) {
  function showPlaybackError(error: unknown) {
    const message = `播放失败：${getErrorMessage(error, '未知错误')}`;
    options.onPlaybackError(message);
  }

  function showPlaybackNotice(message: string, variant: NotificationVariant = 'error') {
    options.onNotify(message, variant);
  }

  function showOutputDeviceFallbackNotice(previousDeviceId: string) {
    if (resolveLocale(options.getLocale()) === 'en-US') {
      showPlaybackNotice(`Output device disconnected. Switched back to system default: ${previousDeviceId}`, 'info');
      return;
    }

    showPlaybackNotice(`输出设备已断开，已回退到系统默认设备：${previousDeviceId}`, 'info');
  }

  return {
    showOutputDeviceFallbackNotice,
    showPlaybackError,
    showPlaybackNotice,
  };
}
