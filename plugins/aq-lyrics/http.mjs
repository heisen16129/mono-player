export function failure(code='SERVICE_UNAVAILABLE'){return Object.assign(new Error(code),{code});}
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
  try{return await fetcher(url,{...options,headers:{...options?.headers},signal:AbortSignal.any([AbortSignal.timeout(10000),...(signal?[signal]:[])])});}
  catch{throw failure(signal?.aborted?'CANCELLED':'SERVICE_UNAVAILABLE');}
}
