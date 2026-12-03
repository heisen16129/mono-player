import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createTrackInfoSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setEnableTrackDurationRefresh(enabled: boolean) {
      settings.value.enableTrackDurationRefresh = enabled;
      persistSettings();
    }
  return { setEnableTrackDurationRefresh };
}
