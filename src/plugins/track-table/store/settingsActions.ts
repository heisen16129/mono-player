import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createTrackTableSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setShowTrackCovers(enabled: boolean) {
      settings.value.showTrackCovers = enabled;
      persistSettings();
    }

  function setShowTrackNumbers(enabled: boolean) {
      settings.value.showTrackNumbers = enabled;
      persistSettings();
    }
  return { setShowTrackCovers, setShowTrackNumbers };
}
