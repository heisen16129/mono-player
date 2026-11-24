import { watch } from 'vue';
import type { AppView } from './useLibraryNavigation';

interface ReadonlyRefValue<T> {
  readonly value: T;
}

interface UseNavigationAvailabilityGuardsOptions {
  activeView: ReadonlyRefValue<AppView>;
  hasMusicSourcePlugin: ReadonlyRefValue<boolean>;
  sourcesEnabled: ReadonlyRefValue<boolean>;
  shouldShowDownloadsMenu: ReadonlyRefValue<boolean>;
  returnToLocalLibrary: () => void;
}

export function useNavigationAvailabilityGuards({
  activeView,
  hasMusicSourcePlugin,
  sourcesEnabled,
  shouldShowDownloadsMenu,
  returnToLocalLibrary,
}: UseNavigationAvailabilityGuardsOptions) {
  watch(
    () => sourcesEnabled.value,
    (enabled) => {
      if (enabled || hasMusicSourcePlugin.value || activeView.value !== 'discover') return;
      returnToLocalLibrary();
    },
  );

  watch(
    () => hasMusicSourcePlugin.value,
    (available) => {
      if (available || activeView.value !== 'discover') return;
      returnToLocalLibrary();
    },
  );

  watch(
    () => shouldShowDownloadsMenu.value,
    (visible) => {
      if (visible || activeView.value !== 'downloads') return;
      returnToLocalLibrary();
    },
  );
}
