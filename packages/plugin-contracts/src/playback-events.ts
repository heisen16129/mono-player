import type {LibraryTrack} from './library';
import type {PlaybackQueueSnapshot} from './playback';

export interface PlaybackState {
  currentPath:string | null;position:number;isPlaying:boolean;duration?:number | null;
  volume:number;speed:number;isMuted?:boolean;spectrumLevels?:number[];
}
export interface PlaybackAudioFrame {sequence:number;sampleRate:number;channels:number;samples:number[]}
export interface PlaybackAdvanced {source:string;track:LibraryTrack | null;position:number}
export interface PlaybackStatusChanged { status: 'playing' | 'paused' | 'stopped' }
export interface PlaybackCoverChanged {id:number;path:string;artwork:string | null;associatedArtwork:string | null;coverVersion:number}
export interface PlaybackOutputDeviceFallback {previousDeviceId:string}
export interface PlaybackLyricsUpdate { source: string; content: string | null; format: string | null }
export interface PlaybackEventMap {
  desktopLyricsClosed:null;
  desktopLyricsVisibilityChanged:boolean;
  lyricsChanged:PlaybackLyricsUpdate;
  state:PlaybackState;audioFrame:PlaybackAudioFrame;advanced:PlaybackAdvanced;queue:PlaybackQueueSnapshot;
  coverChanged:PlaybackCoverChanged;outputDeviceFallback:PlaybackOutputDeviceFallback;error:string;ended:null;
}
export type PlaybackEventTopic = keyof PlaybackEventMap;
export type PlaybackEventSubscription = <K extends PlaybackEventTopic>(topic:K,listener:(value:PlaybackEventMap[K])=>void)=>Promise<()=>void>;
