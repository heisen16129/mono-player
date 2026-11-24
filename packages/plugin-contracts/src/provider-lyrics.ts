import type {ProviderSearchRequest,ProviderSearchPage} from './provider-music';
export interface ProviderLyricsVariant{format:string;content:string}
export interface ProviderLyricsBundle{lyrics:ProviderLyricsVariant[];defaultFormat:string|null}
export interface LyricsProvider{
 search(params:ProviderSearchRequest):Promise<ProviderSearchPage>;
 resolve(params:{trackId:string}):Promise<ProviderLyricsBundle>;
}
