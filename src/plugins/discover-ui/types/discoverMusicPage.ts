import type { Track } from '../../../types/music';
import type { OnlineSearchSnapshot } from './onlineSearch';
import type { PluginSearchProvider, PluginSearchTrack } from '../../../types/plugin';

export interface DiscoverMusicPageProps {
  activePlaybackTrack: Track | null;
  activeTrackKey: string | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  resolvingTrackKey: string | null;
  searchError: string | null;
}

export interface DiscoverMusicPageEmits {
  backLocal: [];
  searchReady: [snapshot: OnlineSearchSnapshot];
  searchStarted: [];
  searchUpdated: [snapshot: OnlineSearchSnapshot];
}

export interface PluginSearchViewProps {
  activeProviderId: string | null;
  activePlaybackTrack: Track | null;
  activeTrackKey: string | null;
  error: string | null;
  favoriteTrackIds: number[];
  hasMore: boolean;
  isPlaying: boolean;
  loadMoreError: string | null;
  loading: boolean;
  loadingMore: boolean;
  providers: PluginSearchProvider[];
  query: string;
  resolvingTrackKey: string | null;
  results: PluginSearchTrack[];
  searchHistory: string[];
}
