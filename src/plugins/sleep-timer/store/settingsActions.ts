import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createSleepTimerSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setSleepTimerAction(action: PlayerSettings['sleepTimerAction']) {
      settings.value.sleepTimerAction = action;
      persistSettings();
    }

  function setSleepTimerMinutes(minutes: number) {
      settings.value.sleepTimerMinutes = minutes;
      persistSettings();
    }
  return { setSleepTimerAction, setSleepTimerMinutes };
}
