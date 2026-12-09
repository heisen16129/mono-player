import type { CoreDownloads } from '../../../../packages/plugin-contracts/src/downloads';
import type { DownloadStateController } from './state';
export interface DownloadService extends CoreDownloads { readonly state: DownloadStateController }
import type { TrackLyrics } from '../../../types/music';

export interface DownloadTrackOptions {
  usePlaybackSource?:boolean;
  preferredQuality?: string | null;
  lyricFormat?: string | null;
  trackLyrics?: TrackLyrics | null;
}

