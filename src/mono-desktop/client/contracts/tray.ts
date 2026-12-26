import type { PlaybackMode } from '../../../mono-web/contracts/src/playback';
import type { PlaybackAdvanced, PlaybackStatusChanged } from '../../../mono-web/contracts/src/playback-events';

export interface TrayState {
  title: string;
  artist: string;
  artwork: string | null;
  isPlaying: boolean;
  playbackMode: PlaybackMode;
  menuItems: { pluginId: string; action: string; label: string; order: number; icon?: 'settings' | 'plug' | 'speaker' | null }[];
}
export interface TrayMenuService {
  state(): Promise<TrayState>;
  action(action: string, pluginId?: string, itemCount?: number): Promise<void>;
  subscribePlaybackStatus(listener: (event: PlaybackStatusChanged) => void): Promise<() => Promise<void>>;
  subscribeTrack(listener: (event: PlaybackAdvanced) => void): Promise<() => Promise<void>>;
}
