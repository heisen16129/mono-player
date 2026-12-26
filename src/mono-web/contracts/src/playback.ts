import type {LibraryTrack} from './library';
import type {PlaybackEventSubscription} from './playback-events';
export interface CorePlayback {
  openDesktopWindow():Promise<void>;
  closeDesktopWindow():Promise<void>;
  isDesktopWindowVisible():Promise<boolean>;
  readQueue():Promise<PlaybackQueueSnapshot>;
  readCurrent():Promise<import('./playback-events').PlaybackAdvanced | null>;
  readPlaybackBar():Promise<PlaybackBarSnapshot>;
  setDesktopContent(content:import('../../../mono-desktop/client/contracts/desktop-presentation').DesktopPresentationContent):Promise<{version:string}>;
  publishLyrics(update:import('./playback-events').PlaybackLyricsUpdate):Promise<void>;
  setDesktopClock(clock:import('../../../mono-desktop/client/contracts/desktop-presentation').DesktopPresentationClock):Promise<void>;
  isPlaying():Promise<boolean>;
  readState():Promise<import('./playback-events').PlaybackState>;
  pause():Promise<void>;
  stop(fade?:boolean):Promise<void>;
  seek(seconds:number):Promise<void>;
  setVolume(volume:number):Promise<void>;
  setMuted(muted:boolean):Promise<void>;
  setSpeed(speed:number):Promise<void>;
  insertNext(track:LibraryTrack):Promise<PlaybackQueueSnapshot>;
  append(track:LibraryTrack):Promise<PlaybackQueueSnapshot>;
  remove(source:string):Promise<PlaybackQueueSnapshot>;
  restoreQueue(options:PlaybackQueueRestore):Promise<PlaybackQueueSnapshot>;
  resume():Promise<void>;
  replaceQueue(options: PlaybackQueueReplacement): Promise<void>;
  play(options: { track: LibraryTrack }): Promise<void>;
  playTrackById(trackId: number): Promise<void>;
  changeQuality(options:PlaybackQualityChange):Promise<PlaybackQueueSnapshot>;
  readSession():Promise<PlaybackSession | null>;
  on:PlaybackEventSubscription;
}
export interface PlaybackBarSnapshot {
  selectedLyrics?: import('./playback-events').PlaybackLyricsUpdate;
  playbackMode: PlaybackMode;
  current: import('./playback-events').PlaybackAdvanced | null;
  audio: import('./playback-events').PlaybackState;
  state: 'idle' | 'ready' | 'playing' | 'paused' | 'buffering';
}
export interface PlaybackCacheCleanup {removedFiles:number;removedBytes:number;remainingBytes:number}
export interface PlaybackCacheStatus {
  files:number;bytes:number;path:string;directories:{name:string;path:string;files:number;bytes:number}[];
}
export type PlaybackMode = 'shuffle' | 'repeat' | 'fixed';
export interface PlaybackSession {
  currentTrack:PlaybackQueueEntry | null;queueTracks:PlaybackQueueEntry[];currentTime:number;playbackMode:PlaybackMode;
  queueSources?: string[];
  queueSource: QueueOrigin | null;
}
export interface PlaybackQualityChange {
  quality:string;startPosition:number;providerId?:string | null;sourceId?:string | null;track?:LibraryTrack | null;
}
export interface PlaybackQueueReplacement {
  tracks:LibraryTrack[];playbackMode:string;crossfadePlayback:boolean;crossfadeDurationMs:number;
}
export interface PlaybackQueueRestore {
  onlyIfEmpty?:boolean;
  tracks:LibraryTrack[];currentSource:string | null;currentTime:number;playbackMode:string;
  queueSources?: string[];
  seamlessPlayback:boolean;crossfadePlayback:boolean;crossfadeDurationMs:number;
}
export interface AudioOutputDevice {id:string;name:string;isDefault:boolean}
export type PlaybackQueueEntry = number | LibraryTrack;
export type LibraryQueueSource =
  | { type: 'all' | 'latest' | 'recent' }
  | { type: 'album'; name: string }
  | { type: 'artist'; name: string | null }
  | { type: 'folder'; path: string };
export type FavoriteQueueSource = { type: 'favorites' };
export type DownloadsQueueSource = { type: 'downloads' };
export type PlaylistQueueSource = { type: 'playlist'; id: string };
export type QueueSource = LibraryQueueSource | FavoriteQueueSource | PlaylistQueueSource | DownloadsQueueSource;
export type QueueOrigin = QueueSource & { query?: string };
export type CollectionPlayback<S extends QueueSource> = {
  source?: S;
  track?: LibraryTrack;
  query?: string;
};
export interface PlaybackQueueSnapshot {
  tracks:PlaybackQueueEntry[];sources:string[];currentSource:string | null;currentIndex:number | null;playbackMode:string;
  queueSource: QueueOrigin | null;
}
