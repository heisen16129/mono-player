import type {DesktopAction} from './desktop-actions';
import type {LibraryTrack} from './library';
import type {PlaybackEventSubscription} from './playback-events';
export interface CorePlayback {
  openDesktopWindow():Promise<void>;
  closeDesktopWindow():Promise<void>;
  isDesktopWindowVisible():Promise<boolean>;
  readQueue():Promise<PlaybackQueueSnapshot>;
  readCurrent():Promise<import('./playback-events').PlaybackAdvanced | null>;
  readPlaybackBar():Promise<PlaybackBarSnapshot>;
  setDesktopContent(content:import('./desktop-presentation').DesktopPresentationContent):Promise<{version:string}>;
  publishLyrics(update:import('./playback-events').PlaybackLyricsUpdate):Promise<void>;
  setDesktopClock(clock:import('./desktop-presentation').DesktopPresentationClock):Promise<void>;
  takeDesktopAction():Promise<DesktopAction|null>;
  isPlaying():Promise<boolean>;
  readState():Promise<import('./playback-events').PlaybackState>;
  pause(fade?:boolean):Promise<void>;
  stop(fade?:boolean):Promise<void>;
  seek(seconds:number):Promise<void>;
  setVolume(volume:number):Promise<void>;
  setMuted(muted:boolean):Promise<void>;
  setSpeed(speed:number):Promise<void>;
  insertNext(track:LibraryTrack):Promise<PlaybackQueueSnapshot>;
  append(track:LibraryTrack):Promise<PlaybackQueueSnapshot>;
  remove(source:string):Promise<PlaybackQueueSnapshot>;
  setPlaybackMode(playbackMode:string):Promise<void>;
  restoreQueue(options:PlaybackQueueRestore):Promise<PlaybackQueueSnapshot>;
  resume():Promise<void>;
  replaceQueue(options: Pick<PlaybackQueueStart, 'tracks' | 'playbackMode' | 'crossfadePlayback' | 'crossfadeDurationMs'>): Promise<void>;
  play(options: { track: LibraryTrack }): Promise<void>;
  startQueue(options:PlaybackQueueStart):Promise<PlaybackQueueSnapshot>;
  next():Promise<void>;
  previous():Promise<void>;
  changeQuality(options:PlaybackQualityChange):Promise<PlaybackQueueSnapshot>;
  readSession():Promise<PlaybackSession | null>;
  defaultCacheDir():Promise<string>;
  systemTempCacheDir():Promise<string>;
  cacheStatus():Promise<PlaybackCacheStatus>;
  clearCache():Promise<PlaybackCacheCleanup>;
  on:PlaybackEventSubscription;
}
export interface PlaybackBarSnapshot {
  playbackMode: PlaybackMode;
  current: import('./playback-events').PlaybackAdvanced | null;
  audio: import('./playback-events').PlaybackState;
  state: 'idle' | 'ready' | 'playing' | 'paused' | 'buffering';
}
export interface PlaybackCacheCleanup {removedFiles:number;removedBytes:number;remainingBytes:number}
export interface PlaybackCacheStatus {
  files:number;bytes:number;path:string;directories:{name:string;path:string;files:number;bytes:number}[];
}
export type PlaybackMode = 'shuffle' | 'repeat' | 'fixed' | 'order' | 'once';
export interface PlaybackSession {
  currentTrack:LibraryTrack | null;queueTracks:LibraryTrack[];currentTime:number;playbackMode:PlaybackMode;
  queueSources?: string[];
}
export interface PlaybackQualityChange {
  quality:string;startPosition:number;providerId?:string | null;sourceId?:string | null;track?:LibraryTrack | null;
}
export interface PlaybackQueueStart {
  tracks:LibraryTrack[];requestedSource:string | null;startPosition:number;playbackMode:string;
  seamlessPlayback:boolean;crossfadePlayback:boolean;crossfadeDurationMs:number;
}
export interface PlaybackQueueRestore {
  onlyIfEmpty?:boolean;
  tracks:LibraryTrack[];currentSource:string | null;currentTime:number;playbackMode:string;
  queueSources?: string[];
  seamlessPlayback:boolean;crossfadePlayback:boolean;crossfadeDurationMs:number;
}
export interface AudioOutputDevice {id:string;name:string;isDefault:boolean}
export interface PlaybackQueueSnapshot {
  tracks:LibraryTrack[];sources:string[];currentSource:string | null;currentIndex:number | null;playbackMode:string;
}
