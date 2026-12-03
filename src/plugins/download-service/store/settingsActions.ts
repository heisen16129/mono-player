import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createDownloadServiceSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setDownloadDir(path: string) {
      settings.value.downloadDir = path;
      persistSettings();
    }
  return { setDownloadDir };
}
