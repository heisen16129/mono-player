import {createHash} from 'node:crypto';
export function failure(code='SERVICE_UNAVAILABLE') { return Object.assign(Error('GD source request failed'),{code}); }
const sources=new Set(['netease','joox','bilibili']);
function identifier(value) {
  if(typeof value==='number'&&Number.isSafeInteger(value))value=String(value);
  if(typeof value!=='string'||!value.length||value.length>128||/[\u0000-\u001f]/u.test(value))throw failure('INVALID_ARGUMENT');
  return value;
}
export function trackId(item) {
  const source=item.source??'netease';if(!sources.has(source))throw failure('INVALID_ARGUMENT');
  const id=identifier(item.id),url=identifier(item.url_id??id),lyric=identifier(item.lyric_id??id);
  const tuple=[source,id,url,lyric];if(item.pic_id!=null)tuple.push(identifier(item.pic_id));
  const encoded=Buffer.from(JSON.stringify(tuple)).toString('base64url');
  if(encoded.length>256)throw failure('INVALID_ARGUMENT');
  return encoded;
}
export function trackIdentity(encoded) {
  if(typeof encoded!=='string'||encoded.length>256||!/^[A-Za-z0-9_-]+$/u.test(encoded))throw failure('INVALID_ARGUMENT');
  let value;try{value=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));}catch{throw failure('INVALID_ARGUMENT');}
  if(!Array.isArray(value)||![4,5].includes(value.length)||!sources.has(value[0]))throw failure('INVALID_ARGUMENT');
  const [source,id,url,lyric,pic]=value;if(trackId({source,id,url_id:url,lyric_id:lyric,pic_id:pic})!==encoded)throw failure('INVALID_ARGUMENT');
  return pic===undefined?{source,id,url,lyric}:{source,id,url,lyric,pic};
}
export function cursor(keyword,limit,page) { return `${page}:${limit}:${createHash('sha256').update(keyword).digest('hex')}`; }
export function pageNumber(keyword,limit,value) {
  if(value==null)return 1;
  const page=Number(value.split(':')[0]);if(!Number.isSafeInteger(page)||page<2||page>10000||cursor(keyword,limit,page)!==value)throw failure('INVALID_ARGUMENT');
  return page;
}
