import {API,request,boundedBody,mediaUrl} from './http.mjs';
import {failure,trackIdentity} from './identity.mjs';
export async function coverUrl(fetcher,trackId,call={}) {
  const identity=trackIdentity(trackId);if(!identity.pic)throw failure('NOT_FOUND');
  const url=new URL(API);for(const [key,value]of Object.entries({types:'pic',source:identity.source,id:identity.pic,size:300}))url.searchParams.set(key,String(value));
  const response=await request(fetcher,url,{},call.signal);if(!response.ok){await response.body?.cancel();throw failure();}
  const text=(await boundedBody(response,16384,call.signal)).toString('utf8').trim();
  let parsed;try{parsed=JSON.parse(text);}catch{parsed=text;}
  return mediaUrl(typeof parsed==='string'?parsed:parsed?.url??parsed?.data?.url??parsed?.data);
}
export async function optionalCoverUrl(fetcher,trackId,call={}) {
  try{return await coverUrl(fetcher,trackId,call);}catch(error){if(call.signal?.aborted||error.code==='CANCELLED')throw error;return null;}
}
