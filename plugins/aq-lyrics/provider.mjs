import {failure} from './http.mjs';
import {text,project,lyrics} from './model.mjs';

export function createLyricsMethods(api,codec){
 return {
  async search({keyword,limit,cursor},call={}){
   if(typeof keyword!=='string'||!keyword.trim()||Array.from(keyword).length>256||!Number.isInteger(limit)||limit<1||limit>100)throw failure('INVALID_ARGUMENT');
   const hash=codec.sha256(keyword);let page=1;const count=Math.min(limit,60);
   if(cursor){try{if(typeof cursor!=='string'||cursor.length>512)throw Error();const value=JSON.parse(codec.decode(cursor));if(value.hash!==hash||value.limit!==limit||!Number.isSafeInteger(value.page)||value.page<1||value.page>10000)throw Error();page=value.page;}catch{throw failure('INVALID_ARGUMENT');}}
   const songs=await api('search/song',{word:keyword.trim(),page,num:count},call);if(!Array.isArray(songs)||songs.length>count)throw failure();
   const tracks=songs.map(song=>project(song,codec));const result={tracks,nextCursor:songs.length===count&&page<10000?codec.encode(JSON.stringify({hash,limit,page:page+1})):null};
   if(codec.byteLength(JSON.stringify(result))>56*1024)throw failure();return result;
  },
  async resolve({sourceRaw},call={}){const id=text(sourceRaw?.id,128);if(!id)throw failure('INVALID_ARGUMENT');return lyrics(await api('lyric',{id},call),codec);},
 };
}
