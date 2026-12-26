import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { computed, type Ref } from 'vue';
import { resolveLocale } from '../../ui-language/i18n';
import type { AppView, LibraryCollection } from '../../navigation/composables/useLibraryNavigation';
import type { usePlayerStore } from '../../../stores/player';

interface UseAppShellStateOptions {
  activeCollection: Ref<LibraryCollection>;
  activeView: Ref<AppView>;
  isLibraryPanelMode: Ref<boolean>;
  player: ReturnType<typeof usePlayerStore>;
}

export function useAppShellState({ activeCollection, activeView, isLibraryPanelMode, player }: UseAppShellStateOptions) {
  const startupLoadingText = computed(() => (
    resolveLocale(readSetting('locale')) === 'en-US'
      ? 'Loading music library...'
      : '正在加载音乐库...'
  ));

  const shouldShowLibraryResizeHandle = computed(() => {
    if (activeView.value === 'artists' || activeView.value === 'downloads') return true;
    return activeView.value === 'library' && activeCollection.value === 'all' && isLibraryPanelMode.value;
  });

  const hasThemeBackground = computed(() => {
    return player.customThemes.some((theme) => theme.id === player.theme && Boolean(theme.background));
  });

  return {
    hasThemeBackground,
    shouldShowLibraryResizeHandle,
    startupLoadingText,
  };
}
