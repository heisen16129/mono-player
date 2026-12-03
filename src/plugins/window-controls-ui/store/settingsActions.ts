import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createWindowControlsUiSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setCloseAction(action: PlayerSettings['closeAction']) {
      settings.value.closeAction = action;
      persistSettings();
    }
  return { setCloseAction };
}
