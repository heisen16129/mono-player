import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createCoverEditorSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setEnableTrackCoverEdit(enabled: boolean) {
      settings.value.enableTrackCoverEdit = enabled;
      persistSettings();
    }
  return { setEnableTrackCoverEdit };
}
