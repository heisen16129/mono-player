const sensitive=/^(key|apiKey|token|accessToken|authorization|cookie|password|secret|signature|sign|sig)$/iu;
function clean(value,secrets){
 if(typeof value==='string'){
  let result=value;for(const secret of secrets)if(secret)result=result.split(secret).join('[REDACTED]');
  if(/^https?:\/\//iu.test(result)){try{const url=new URL(result);return `${url.origin}${url.pathname}${url.search?'?[REDACTED]':''}`;}catch{}}
  return result;
 }
 if(Array.isArray(value))return value.map(item=>clean(item,secrets));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,sensitive.test(key)?'[REDACTED]':clean(item,secrets)]));
 return value;
}
export function log(event,data,secrets=[]){
 try{process.stderr.write(`[huyao-kuwo] ${JSON.stringify({event,...clean(data,secrets)})}\n`);}catch{}
}
