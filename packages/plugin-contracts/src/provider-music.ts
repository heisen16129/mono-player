import type {MediaSeconds} from './index';
export interface ProviderTrack{id:string;title:string;artists:string[];album:string;duration:MediaSeconds|null;artwork?:string|null;detail?:Record<string,unknown>|null}
export interface ProviderSearchRequest{keyword:string;cursor?:string|null;limit:number}
export interface ProviderSearchPage{tracks:ProviderTrack[];nextCursor:string|null}
export interface ProviderQuality{id:string;name:string;available:boolean}
export interface ProviderQualities{options:ProviderQuality[];defaultQuality:string|null}
export interface ProviderPlaybackSource {
 url:string;quality:{actualQuality:string;options:ProviderQuality[]};title?:string|null;artists?:string[]|null;
 album?:string|null;duration?:MediaSeconds|null;artwork?:string|null;
}
export interface MusicProvider {
 search(params:ProviderSearchRequest):Promise<ProviderSearchPage>;
 qualities(params:{trackId:string}):Promise<ProviderQualities>;
 resolve(params:{trackId:string;qualityId:string;detail?:Record<string,unknown>|null}):Promise<ProviderPlaybackSource>;
}
