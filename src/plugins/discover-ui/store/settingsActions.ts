import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createDiscoverUiSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setSearchHistoryLimit(limit: number) {
      settings.value.searchHistoryLimit = limit;
      persistSettings();
    }
  return { setSearchHistoryLimit };
}
