import type {LibraryTrack as Track} from './library';
import type {LyricsBundle as TrackLyrics} from './lyrics';

export interface DownloadItem {
  id: string;
  generation?:string | null;
  title: string;
  artist: string[] | null;
  album: string | null;
  duration: number | null;
  sourceName: string;
  sourceId: string;
  artwork?: string | null;
  status: 'queued' | 'resolving' | 'downloading' | 'downloaded' | 'failed' | 'paused';
  progress: number;
  createdAt: number;
  downloadRequest?: {
    taskId?: string;
    downloadDir: string;
    track: Track;
    preferredQuality?: string | null;
    qualityFallback?: string | null;
    lyricFormat?: string | null;
    trackLyrics?: TrackLyrics | null;
  } | null;
  filePath?: string | null;
  lyricsPath?: string | null;
  error?: string | null;
}

export interface DownloadQueueEvent {
  title?: string;
  taskId: string;
  status: 'queued' | 'resolving' | 'downloading' | 'downloaded' | 'failed' | 'paused' | 'removed';
  progress: number;
  filePath: string | null;
  lyricsPath: string | null;
  error: string | null;
}

export interface DownloadSnapshot {
  downloaded:DownloadItem[];downloading:DownloadItem[];downloadedKeys:string[];pendingKeys:string[];
}
export interface CoreDownloads {
  play(input: import('./playback').CollectionPlayback<import('./playback').DownloadsQueueSource>): Promise<void>;
  enqueue(request:DownloadRequest):Promise<{taskId:string}>;
  snapshot():Promise<DownloadSnapshot>;
  statuses(keys: string[]): Promise<Record<string, string>>;
  pause(id:string):Promise<void>;
  resume(id:string):Promise<void>;
  retry(id:string):Promise<void>;
  clearRecord(id:string):Promise<void>;
  reveal(id:string):Promise<void>;
  deleteFiles(id:string):Promise<void>;
  saveLyrics(request:SaveLyricsRequest):Promise<{path:string}>;
  saveCover(request:SaveCoverRequest):Promise<{path:string|null;embeddedInTrack:boolean;artwork?:string|null}>;
  onEvent(listener:(event:DownloadQueueEvent)=>void):Promise<()=>void>;
}

export interface DownloadRequest {
  usePlaybackSource?:boolean;
  downloadDir:string;
  track:Track;
  preferredQuality?:string|null;
  qualityFallback?:string|null;
  lyricFormat?:string|null;
  trackLyrics?:TrackLyrics|null;
}
export interface SaveLyricsRequest {
  downloadDir:string;title:string;artist:string|null;lyrics:string;format:string;
}
export interface SaveCoverRequest {
  downloadDir:string;trackId:number;trackPath?:string|null;title:string;artist:string|null;
  artworkUrl?:string|null;mimeType?:string|null;data?:number[]|null;
}
