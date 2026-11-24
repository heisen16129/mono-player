import type {CoreSources} from '../../packages/plugin-contracts/src/sources';
import type { PluginSearchProvider, PluginSearchTrack } from '../types/plugin';
import type { TrackLyrics } from '../types/music';
import {searchSource} from './sourceSearch';

export type PluginLyricsMetadata = TrackLyrics;

export interface PluginSearchPage {
  tracks: PluginSearchTrack[];
  isEnd: boolean;
}

export async function listPluginSearchProviders(service:CoreSources|undefined):Promise<PluginSearchProvider[]> {
  if(!service)throw new Error('Core sources service is unavailable');return service.listSources({capability:'music'});
}
export async function listPluginLyricSearchProviders(service:CoreSources|undefined):Promise<PluginSearchProvider[]> {
  if(!service)throw new Error('Core sources service is unavailable');return service.listSources({capability:'lyrics'});
}

export interface OnlineMusicSearchResult extends PluginSearchPage {
  nextCursor: string | null;
}

export function searchPluginMusic(service:CoreSources|undefined,keyword:string,providerId:string,sessionId:string|null=null,signal?:AbortSignal):Promise<OnlineMusicSearchResult>{
  return searchSource(service,'music',keyword,providerId,sessionId,signal);
}
export function searchPluginLyrics(service:CoreSources|undefined,keyword:string,providerId:string,sessionId:string|null=null,signal?:AbortSignal):Promise<OnlineMusicSearchResult>{
  return searchSource(service,'lyrics',keyword,providerId,sessionId,signal);
}

export type {SourcePlaybackGuard as PluginLyricsPlaybackGuard} from '../../packages/plugin-contracts/src/sources';
import type {SourcePlaybackGuard as PluginLyricsPlaybackGuard} from '../../packages/plugin-contracts/src/sources';

export async function getPluginLyricsMetadata(service:CoreSources|undefined,track:PluginSearchTrack,playbackGuard?:PluginLyricsPlaybackGuard):Promise<PluginLyricsMetadata | null>{
  if(!service)throw new Error('Core sources service is unavailable');
  return service.resolveLyrics(track,playbackGuard);
}



export async function searchPluginCoverCandidates(service:CoreSources|undefined,keyword:string,providerId:string|null):Promise<PluginSearchPage>{
  if(!providerId)throw new Error('请选择搜索来源。');
  if(!keyword.trim())return {tracks:[],isEnd:true};
  if(!service)throw new Error('Core sources service is unavailable');
  return service.search({capability:'covers',keyword:keyword.trim(),sourceId:providerId});
}
