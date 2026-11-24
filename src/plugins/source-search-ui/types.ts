import type { ShallowRef } from 'vue';
import type { SegmentTabItem } from './components/SegmentTabs.vue';
import type { PluginSearchTrack } from '../../types/plugin';

export interface SourceSearchDialogOptions {
  label: string;
  providerLabel: string;
  searchingText?: string;
  zIndex?: number;
  isLoadingMore: boolean;
  isSearching: boolean;
  providerId: string | null;
  providers: unknown[];
  query: string;
  resolvingTrackKey: string | null;
  results: PluginSearchTrack[];
  status: string;
  tabItems: SegmentTabItem[];
  trackKey(track: PluginSearchTrack): string;
  apply(track: PluginSearchTrack): void;
  close(): void;
  scroll(event: Event): void;
  search(): void;
  selectProvider(id: string | null): void;
  updateQuery(value: string): void;
}
export interface SourceSearchDialogHandle {
  update(options: SourceSearchDialogOptions): void;
  close(): void;
}
export interface SourceSearchDialogSession { id: number; options: SourceSearchDialogOptions }
export interface SourceSearchUIService {
  readonly dialogs: Readonly<ShallowRef<readonly SourceSearchDialogSession[]>>;
  open(options: SourceSearchDialogOptions): SourceSearchDialogHandle;
  dismiss(id: number): void;
  dispose(): void;
}
