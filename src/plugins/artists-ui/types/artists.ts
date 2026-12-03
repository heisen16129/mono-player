import type { Track } from '../../../types/music';

export interface ArtistTrackListProps {
  activeTrack: Track | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  label: string;
  tracks: Track[] | null;
}


