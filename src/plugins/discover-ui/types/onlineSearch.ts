import type { PluginSearchTrack } from '../../../types/plugin';
import type { DiscoverSearchService } from '../../../../packages/plugin-contracts/src/discover-search';

export type AppDiscoverSearchService = DiscoverSearchService<PluginSearchTrack>;

export interface OnlineSearchSnapshot {
  activeProviderId: string | null;
  isOpen: boolean;
  query: string;
  results: PluginSearchTrack[];
}
