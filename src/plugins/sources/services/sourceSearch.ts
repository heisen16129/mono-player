import type {CoreSources,SourceKind,SourceSearchResult} from '../../../../packages/plugin-contracts/src/sources';
export async function searchSource(service:CoreSources|undefined,capability:SourceKind,keyword:string,sourceId:string,cursor:string|null=null,signal?:AbortSignal):Promise<SourceSearchResult>{
 if(!service)throw new Error('Core sources service is unavailable');
 if(signal?.aborted)throw new Error('Search request was canceled');
 const result=await service.search({capability,keyword,sourceId,...(cursor?{cursor}:{})},{signal});
 if(signal?.aborted)throw new Error('Search request was canceled');return result;
}
