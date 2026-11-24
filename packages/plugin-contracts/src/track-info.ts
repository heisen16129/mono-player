export interface UpdateTrackMetadataRequest {
  id: number;
  path: string;
  title: string;
  artist: string | null;
  album: string | null;
  year: number | null;
  genre: string | null;
  trackNumber: number | null;
}

export interface UpdateTrackMetadataResult {
  id: number;
  title: string;
  artist: string[];
  album: string | null;
  year: number | null;
  genre: string | null;
  trackNumber: number | null;
}

export interface RefreshTrackDurationRequest {
  id: number;
  path: string;
}

export interface RefreshTrackDurationResult {
  id: number;
  duration: number;
}

export interface ReadTrackAudioInfoRequest {
  path: string;
}

export interface TrackAudioInfo {
  durationSeconds: number | null;
  containerFormat: string | null;
  codec: string | null;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  bitDepth: number | null;
  lossless: boolean | null;
  channels: number | null;
  fileSizeBytes: number | null;
}

export interface TrackInfoService {
  updateCover(request: UpdateTrackCoverRequest): Promise<{ artwork: string | null }>;
  cropCover(request: CropCoverImageRequest): Promise<{ path: string }>;
  readCoverOriginal(path: string): Promise<string | null>;
  revealFile(path: string): Promise<void>;
  readAudioInfo(request: ReadTrackAudioInfoRequest): Promise<TrackAudioInfo>;
  updateMetadata(request: UpdateTrackMetadataRequest): Promise<UpdateTrackMetadataResult>;
  refreshDuration(request: RefreshTrackDurationRequest): Promise<RefreshTrackDurationResult>;
}

export interface UpdateTrackCoverRequest {
  trackId: number;
  path: string;
  coverPath: string;
  embedMetadata?: boolean;
}
export type CropCoverImageRequest = {
  x: number;
  y: number;
  size: number;
} & ({ imageDataUrl: string; imagePath?: string } | { imageDataUrl?: undefined; imagePath: string });
