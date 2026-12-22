import type { Track } from '../../../types/music';
import type { QueueOrigin } from '../../../../packages/plugin-contracts/src/playback';

export interface ArtistTrackListProps {
  activeTrack: Track | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  label: string;
  queueOrigin?: QueueOrigin;
  tracks: Track[] | null;
}


