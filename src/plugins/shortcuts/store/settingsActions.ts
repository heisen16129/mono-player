import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';
import type { ShortcutAction } from '../types/shortcuts';

export function createShortcutsSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setEnableAppShortcuts(enabled: boolean) {
      settings.value.enableAppShortcuts = enabled;
      persistSettings();
    }

  function setAppShortcut(action: ShortcutAction, shortcut: string) {
      settings.value.appShortcuts = { ...settings.value.appShortcuts, [action]: shortcut };
      persistSettings();
    }
  return { setEnableAppShortcuts, setAppShortcut };
}
