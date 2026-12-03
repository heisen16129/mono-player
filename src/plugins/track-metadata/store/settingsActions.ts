import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createTrackMetadataSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setEnableTrackMetadataEdit(enabled: boolean) {
      settings.value.enableTrackMetadataEdit = enabled;
      persistSettings();
    }
  return { setEnableTrackMetadataEdit };
}
