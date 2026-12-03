import manifest from './manifest.json' assert { type: 'json' };
import {api,mediaUrl} from './http.mjs';
import {cursor,failure,pageNumber,trackId,trackIdentity} from './identity.mjs';
import {optionalCoverUrl} from './covers.mjs';
const qualities = manifest.configSchema.fields.defaultQuality.options;
const availableQuality=id=>qualities.some(option=>option.id===id && option.available);
function text(value){if(typeof value!=='string'||/[\u0000-\u001f]/u.test(value))throw failure();return value;}
function project(item) {
  const artists=Array.isArray(item.artist)?item.artist.map(item=>typeof item==='string'?item:item?.name):typeof item.artist==='string'?[item.artist]:[];
  return {id:trackId(item),title:text(item.name??item.title??'Unknown Track'),artists:artists.map(text),album:text(item.album??''),duration:null};
}
function resolvedItem(payload) {
  if(typeof payload?.url==='string')return payload;
  if(typeof payload?.data?.url==='string')return payload.data;
  throw failure();
}
export function createProvider({fetcher=globalThis.fetch,getConfig=async()=>({defaultQuality:'320'})}={}) {
  async function search({keyword,limit,cursor:continuation},call={}) {
    const page=pageNumber(keyword,limit,continuation),count=Math.min(limit,30);
    const payload=await api(fetcher,{types:'search',source:'netease',name:keyword,count,pages:page},call.signal);
    const items=Array.isArray(payload)?payload:payload?.data;if(!Array.isArray(items)||items.length>count)throw failure();
    const tracks=items.map(project);if(Buffer.byteLength(JSON.stringify(tracks))>56*1024)throw failure();
    return {tracks,nextCursor:items.length===count?cursor(keyword,limit,page+1):null};
  }
  return {
    music:{search,
      async qualities({trackId}){trackIdentity(trackId);const configured=(await getConfig()).defaultQuality??'320';if(!qualities.some(option=>option.id===configured && option.available))throw failure();return {options:qualities.map(option=>({...option})),defaultQuality:configured};},
      async resolve({trackId,qualityId,sourceRaw},call={}){const identity=trackIdentity(trackId);if(!availableQuality(qualityId))throw failure('INVALID_ARGUMENT');const payload=resolvedItem(await api(fetcher,{types:'url',source:identity.source,id:identity.url,br:qualityId},call.signal));const actual=payload.actualQuality??payload.quality??payload.level??payload.br;if(String(actual)!==qualityId)throw failure();return {artwork:typeof sourceRaw?.artwork==='string'?mediaUrl(sourceRaw.artwork):await optionalCoverUrl(fetcher,trackId,call),url:mediaUrl(payload.url),quality:{actualQuality:String(actual),options:qualities.map(option=>({...option}))}};},
    },
    lyrics:{search,
      async resolve({trackId},call={}){const identity=trackIdentity(trackId);const payload=await api(fetcher,{types:'lyric',source:identity.source,id:identity.lyric},call.signal);const lyrics=[];for(const [key,format]of [['lyric','lrc'],['tlyric','trans']]){const content=payload?.[key];if(typeof content!=='string'||!content.trim())continue;if(Array.from(content).length>12288||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(content))throw failure();lyrics.push({format,content});}if(!lyrics.length)return null;if(lyrics.reduce((size,item)=>size+Buffer.byteLength(item.content),0)>48*1024)throw failure();return {lyrics,defaultFormat:lyrics[0].format};},
    },
    close:()=>{},
  };
}
