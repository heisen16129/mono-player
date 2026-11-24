import type { Component, ComputedRef } from 'vue';
import type { PluginPlaybackQuality } from './plugin';
import type { PlaybackMetaControlProps, TransportControlProps } from './playerDock';

export interface PlayerDockController {
  controlsOutlet?: Component;
  playbackMetaControlProps: ComputedRef<PlaybackMetaControlProps>;
  transportControlProps: ComputedRef<TransportControlProps>;
  progress: ComputedRef<number>;
  totalDuration: ComputedRef<number>;
  togglePlayback: () => void;
  requestNextTrack: () => void;
  requestPreviousTrack: () => void;
  requestFavoriteToggle: () => void;
  requestPlaybackModeToggle: () => void;
  previewSeekAudio: (event: Event) => void;
  commitSeekAudio: () => void;
  changeVolume: (value: number) => void;
  toggleMute: () => void;
  changePlaybackRate: (value: number) => void;
  downloadActiveTrack: () => void;
  changeLyricFormat: (format: string) => void;
  changeOnlineQuality: (quality: PluginPlaybackQuality) => void;
  openDesktopLyrics: () => void;
}
