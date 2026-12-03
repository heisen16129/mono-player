import type { LibraryTrack } from './library';

export interface PlaybackQueueContext {
  readonly activeTrack: LibraryTrack | null;
  readonly queueTracks: readonly LibraryTrack[];
  readonly isPlaying: boolean;
  readonly isPreparingActiveTrack: boolean;
  readonly locale: string;
  readonly showTrackCovers: boolean;
  readonly showTrackNumbers: boolean;
}
export interface PlaybackQueueViewSnapshot {
  readonly isOpen: boolean;
  readonly context: PlaybackQueueContext | null;
}
export interface PlaybackQueueService {
  getSnapshot(): PlaybackQueueViewSnapshot;
  subscribe(listener: () => void): () => void;
  toggle(): void;
  close(): void;
  locate(): Promise<void>;
  play(track: LibraryTrack): Promise<void>;
}
