import {failure} from './identity.mjs';
export const API='https://music-api.gdstudio.xyz/api.php';
const headers={Referer:'https://music.gdstudio.xyz/','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'};
export async function boundedBody(response,maximum,signal) {
  if(!response.body)throw failure();
  const length=response.headers.get('content-length');if(length!==null&&(!/^\d+$/u.test(length)||Number(length)>maximum)){await response.body.cancel();throw failure();}
  const reader=response.body.getReader();const chunks=[];let lengthRead=0,complete=false;
  try{while(true){const {done,value}=await reader.read();if(done){complete=true;break;}lengthRead+=value.length;if(lengthRead>maximum)throw failure();chunks.push(value);}return Buffer.concat(chunks,lengthRead);}
  catch{throw failure(signal?.aborted?'CANCELLED':'SERVICE_UNAVAILABLE');}
  finally{if(!complete)await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function request(fetcher,url,options,signal) {
  if(signal?.aborted)throw failure('CANCELLED');
  try{return await fetcher(url,{...options,headers:{...headers,...options?.headers},signal:AbortSignal.any([AbortSignal.timeout(10000),...(signal?[signal]:[])])});}
  catch{throw failure(signal?.aborted?'CANCELLED':'SERVICE_UNAVAILABLE');}
}
export async function api(fetcher,parameters,signal) {
  const url=new URL(API);for(const [key,value]of Object.entries(parameters))url.searchParams.set(key,String(value));
  const response=await request(fetcher,url,{},signal);if(!response.ok){await response.body?.cancel();throw failure();}
  const bytes=await boundedBody(response,1024*1024,signal);if(signal?.aborted)throw failure('CANCELLED');
  try{return JSON.parse(bytes.toString('utf8'));}catch{throw failure();}
}
export function mediaUrl(value) {
  let url;try{url=new URL(value);}catch{throw failure();}
  if(url.protocol!=='https:'||url.username||url.password||!url.hostname||url.hash)throw failure();
  return url.href;
}
