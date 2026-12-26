import type { PluginSearchTrack } from '../../../types/plugin';

export interface PluginSearchPage {
  tracks: PluginSearchTrack[];
  isEnd: boolean;
}

export interface OnlineMusicSearchResult extends PluginSearchPage {
  nextCursor: string | null;
}
