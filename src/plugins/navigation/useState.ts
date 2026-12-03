import { useLibraryNavigation } from './composables/useLibraryNavigation';
import { usePluginService } from '../remote-client/useService';
import type {} from './index';
export function useNavigationState() {
  return useLibraryNavigation(() => null, usePluginService('mono.navigation'));
}
