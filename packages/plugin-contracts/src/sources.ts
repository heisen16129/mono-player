import type {LyricsBundle} from './lyrics';
/** Trusted application catalog; provider execution is a separate runtime. */
export interface SourceProvider {
  id:string;name:string;pluginId?:string;runtime:'module'|'node'|'host-js';enabled:boolean;covers?:boolean;instanceId?:string;moduleId?:string;
}
export type SourceKind='music'|'lyrics';
export interface SourceSearchRequest {capability:SourceKind|'covers';sourceId:string;keyword:string;cursor?:string|null;limit?:number}
export interface SourceSearchTrack {
  id:string;providerId:string;providerName:string;title:string;artist:string[];album:string;duration:number|null;
  artwork?:string|null;year?:number|null;genre?:string|null;trackNumber?:number|null;sourceRaw?:unknown;
}
export interface SourceSearchPage {tracks:SourceSearchTrack[];isEnd:boolean}
export interface SourceSearchResult extends SourceSearchPage {nextCursor:string|null}
export interface SourceQualityOption {id:string;name:string;available:boolean;reason?:string|null}
export interface SourceQualities {qualities:SourceQualityOption[];defaultQuality?:string|null}
export interface SourcePlaybackGuard {providerId:string;sourceId:string}
export interface CoreSources {
  resolveCover(track:SourceSearchTrack):Promise<{url:string}|null>;
  search(input:SourceSearchRequest,options?:{signal?:AbortSignal}):Promise<SourceSearchResult>;
  resolveLyrics(track:SourceSearchTrack,playbackGuard?:SourcePlaybackGuard):Promise<LyricsBundle | null>;
  qualities(track:SourceSearchTrack):Promise<SourceQualities>;
  listSources(input:{capability:SourceKind|'covers'}):Promise<SourceProvider[]>;
}
