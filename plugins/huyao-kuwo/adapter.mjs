import manifest from './manifest.json' assert { type: 'json' };
import {createHash,randomUUID} from 'node:crypto';
import {log} from './diagnostics.mjs';
import {failure,request,boundedBody,mediaUrl} from './http.mjs';
const API='https://api.yaohud.cn/api/music/kuwo';
const qualities = manifest.configSchema.fields.defaultQuality.options;
function text(value,max=1024){const s=typeof value==='string'?value:typeof value==='number'?String(value):'';if(s.length>max||/[\u0000-\u001f]/u.test(s)){log('text.invalid',{type:typeof value,value,max,length:s.length});throw failure();}return s;}
function artwork(value){try{return typeof value==='string'&&value.trim()?mediaUrl(text(value.trim(),2048)):null;}catch{return null;}}
function identity(id){try{const v=JSON.parse(Buffer.from(id,'base64url').toString());if(Object.keys(v).sort().join(',')!=='id,title'||!text(v.id,64)||!text(v.title,100))throw Error();return v;}catch{throw failure('INVALID_ARGUMENT');}}
export function createProvider({fetcher=globalThis.fetch,getConfig}={}){
 let active=true;
 let resolvedDetail=null;
 const check=signal=>{if(!active||signal?.aborted)throw failure('CANCELLED');};
 async function api(parameters,call={}){
  check(call.signal);const config=await getConfig();const key=text(config.apiKey,512).trim();
  if(!key)throw new Error('请先在插件设置中填写狐妖接口密钥');
  const url=new URL(API);for(const [k,v]of Object.entries({key,...parameters}))url.searchParams.set(k,String(v));
  const requestId=randomUUID(),started=Date.now();
  log('api.request',{requestId,method:'GET',endpoint:API,params:parameters},[key]);
  try{
   const response=await request(fetcher,url,{},call.signal);
   const bytes=await boundedBody(response,2*1024*1024,call.signal);check(call.signal);
   let data;try{data=JSON.parse(bytes.toString('utf8'));}catch{
    log('api.response',{requestId,status:response.status,elapsedMs:Date.now()-started,body:bytes.toString('utf8')},[key]);throw failure();
   }
   log('api.response',{requestId,status:response.status,elapsedMs:Date.now()-started,body:data},[key]);
   if(!response.ok)throw failure();
   if(data.code!==200)throw new Error(text(data.msg)||'狐妖接口请求失败');
   return data;
  }catch(error){log('api.error',{requestId,elapsedMs:Date.now()-started,code:error?.code??'SERVICE_FAILED',aborted:!!call.signal?.aborted},[key]);throw error;}
 }

 async function search({keyword,limit,cursor},call={}){
  if(typeof keyword!=='string'||!keyword.trim()||keyword.length>256||!Number.isInteger(limit)||limit<1||limit>100)throw failure('INVALID_ARGUMENT');
  const queryHash=createHash('sha256').update(keyword).digest('hex');let page=1;if(cursor){try{const c=JSON.parse(Buffer.from(cursor,'base64url').toString());if(c.queryHash!==queryHash||c.limit!==limit||!Number.isInteger(c.page)||c.page<1||c.page>100)throw Error();page=c.page;}catch{throw failure('INVALID_ARGUMENT');}}
  const payload=await api({msg:keyword,g:page*limit},call);if(!Array.isArray(payload.data?.songs))throw failure();
  const songs=payload.data.songs.slice((page-1)*limit,page*limit);
  const tracks=songs.flatMap(song=>{
   const id=text(song.rid,64),title=text(song.name);
   if(!id||!title)return [];
   const fallbackTitle=Array.from(title).slice(0,100);
   let encoded=Buffer.from(JSON.stringify({id,title:fallbackTitle.join('')})).toString('base64url');
   while((encoded.length>256 || fallbackTitle.join('').length>100) && fallbackTitle.length>1){
    fallbackTitle.pop();
    encoded=Buffer.from(JSON.stringify({id,title:fallbackTitle.join('')})).toString('base64url');
   }
   if(encoded.length>256)return [];
   return [{id:encoded,title,artists:[text(song.singer||'未知歌手',Infinity)],album:text(song.album),duration:null,artwork:artwork(song.image),sourceRaw:song}];
  });
  if(Buffer.byteLength(JSON.stringify(tracks))>56*1024)throw failure();
  return {tracks,nextCursor:songs.length===limit&&page<100?Buffer.from(JSON.stringify({queryHash,limit,page:page+1})).toString('base64url'):null};
 }
 async function sourceRaw(trackId,quality,call,candidate){const id=identity(trackId);if(candidate && String(candidate.rid)!==id.id)throw failure('INVALID_ARGUMENT');const payload=await api({msg:candidate?.name??id.title,action:'song',id:candidate?.rid??id.id,size:quality},call);resolvedDetail={trackId,payload};return payload;}
 async function defaultQuality(){const q=(await getConfig()).defaultQuality??'lossless';if(!qualities.some(option=>option.id===q && option.available))throw failure('INVALID_ARGUMENT');return q;}
 return {async resolveCover(track){if(track.artwork)return {url:mediaUrl(track.artwork)};const payload=await sourceRaw(track.id,await defaultQuality(),{},track.sourceRaw);const url=artwork(payload.data?.picture);return url?{url}:null;},music:{search,
  async qualities({trackId}){identity(trackId);return {options:qualities.map(option=>({...option})),defaultQuality:await defaultQuality()};},
  async resolve({trackId,qualityId,sourceRaw: candidate},call={}){if(!qualities.some(option=>option.id===qualityId && option.available))throw failure('INVALID_ARGUMENT');const payload=await sourceRaw(trackId,qualityId,call,candidate);const data=payload.data??{};const singer=candidate?.singer??data.artist??data.songname;const duration=Number(data.duration);return {url:mediaUrl(data.vipmusic?.url),quality:{actualQuality:qualityId,options:qualities.map(option=>({...option}))},title:text(candidate?.name??identity(trackId).title),artists:typeof singer==='string'?[singer]:null,album:typeof candidate?.album==='string'?candidate.album:typeof data.album==='string'?data.album:null,duration:data.duration!=null&&Number.isFinite(duration)&&duration>=0?duration:null,artwork:artwork(data.picture)};}},
 lyrics:{search,async resolve({trackId,sourceRaw: candidate},call={}){check(call.signal);identity(trackId);if(candidate && String(candidate.rid)!==identity(trackId).id)throw failure('INVALID_ARGUMENT');const payload=resolvedDetail?.trackId===trackId?resolvedDetail.payload:await sourceRaw(trackId,await defaultQuality(),call,candidate);const content=payload.data?.lyric?.lrc;if(typeof content!=='string'||!content.trim())return null;const trimmed=content.trim();if(Array.from(trimmed).length>12288||Buffer.byteLength(trimmed)>48*1024)throw failure();return {defaultFormat:'lrc',lyrics:[{format:'lrc',content:trimmed}]};}},
 close(){active=false;resolvedDetail=null;}};
}
