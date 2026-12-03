import type { CoreSources } from '../../../../packages/plugin-contracts/src/sources';
import type { PluginSearchProvider } from '../../../types/plugin';
import { searchSource } from './sourceSearch';
import type { OnlineMusicSearchResult } from '../types/search';

export async function listPluginSearchProviders(service:CoreSources|undefined):Promise<PluginSearchProvider[]> {
  if(!service)throw new Error('Core sources service is unavailable');return service.listSources({capability:'music'});
}

export function searchPluginMusic(service:CoreSources|undefined,keyword:string,providerId:string,sessionId:string|null=null,signal?:AbortSignal):Promise<OnlineMusicSearchResult>{
  return searchSource(service,'music',keyword,providerId,sessionId,signal);
}
