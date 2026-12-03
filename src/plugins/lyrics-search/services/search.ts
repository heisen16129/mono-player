import type { CoreSources } from '../../../../packages/plugin-contracts/src/sources';
import type { PluginSearchProvider, PluginSearchTrack } from '../../../types/plugin';
import { searchSource } from '../../sources/services/sourceSearch';
import type { PluginLyricsMetadata } from '../types/search';
import type { OnlineMusicSearchResult } from '../../sources/types/search';
import type { PluginLyricsPlaybackGuard } from '../types/search';

export async function listPluginLyricSearchProviders(service:CoreSources|undefined):Promise<PluginSearchProvider[]> {
  if(!service)throw new Error('Core sources service is unavailable');return service.listSources({capability:'lyrics'});
}

export function searchPluginLyrics(service:CoreSources|undefined,keyword:string,providerId:string,sessionId:string|null=null,signal?:AbortSignal):Promise<OnlineMusicSearchResult>{
  return searchSource(service,'lyrics',keyword,providerId,sessionId,signal);
}

export async function getPluginLyricsMetadata(service:CoreSources|undefined,track:PluginSearchTrack,playbackGuard?:PluginLyricsPlaybackGuard):Promise<PluginLyricsMetadata | null>{
  if(!service)throw new Error('Core sources service is unavailable');
  return service.resolveLyrics(track,playbackGuard);
}
