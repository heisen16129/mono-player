import type { PlaybackMode } from './playback';
import type { PlaybackAdvanced, PlaybackStatusChanged } from './playback-events';

export interface TrayState {
  title: string;
  artist: string;
  artwork: string | null;
  isPlaying: boolean;
  playbackMode: PlaybackMode;
  menuItems: { pluginId: string; action: string; label: string; order: number }[];
}
export interface TrayMenuService {
  state(): Promise<TrayState>;
  action(action: string, pluginId?: string): Promise<void>;
  subscribePlaybackStatus(listener: (event: PlaybackStatusChanged) => void): Promise<() => Promise<void>>;
  subscribeTrack(listener: (event: PlaybackAdvanced) => void): Promise<() => Promise<void>>;
}
