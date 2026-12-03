import { useDownloadVisibility } from './useVisibility';
import { watch } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../navigation';
import type {} from '../discover-ui';

export function useDownloadPageAvailability() {
  const available = useDownloadVisibility();
  const ctx = usePluginContext();
  watch(available, visible => {
    const navigation = ctx.get('mono.navigation');
    if (visible || navigation?.getSnapshot().activeView !== 'downloads') return;
    ctx.get('mono.discover-ui.search')?.reset();
    navigation.openLibraryView();
  }, { immediate: true, flush: 'post' });
}
