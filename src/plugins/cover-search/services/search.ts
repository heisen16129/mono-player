import type { CoreSources } from '../../../../packages/plugin-contracts/src/sources';
import type { PluginSearchPage } from '../../sources/types/search';

export async function searchPluginCoverCandidates(service:CoreSources|undefined,keyword:string,providerId:string|null):Promise<PluginSearchPage>{
  if(!providerId)throw new Error('请选择搜索来源。');
  if(!keyword.trim())return {tracks:[],isEnd:true};
  if(!service)throw new Error('Core sources service is unavailable');
  return service.search({capability:'covers',keyword:keyword.trim(),sourceId:providerId});
}
