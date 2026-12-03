import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createPlaybackBarSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setLyricsDockMode(mode: PlayerSettings['lyricsDockMode']) {
      settings.value.lyricsDockMode = mode;
      persistSettings();
    }
  return { setLyricsDockMode };
}
