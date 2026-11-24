import { failure } from './http.mjs';
import { createLyricsMethods } from './provider.mjs';

const apiRoot = 'https://api.vkeys.cn/v2/music/tencent/';
const codec = {
  encode: text => globalThis.encodeBase64Url(text),
  decode: text => globalThis.decodeBase64Url(text),
  sha256: text => globalThis.sha256Hex(text),
  byteLength: text => globalThis.utf8ByteLength(text),
  artwork: text => globalThis.normalizeHttpUrl(text),
};

async function request(path, params) {
  const query = Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  try {
    const response = JSON.parse(await globalThis.httpRequest(`${apiRoot}${path}?${query}`, JSON.stringify({method:'GET'})));
    if (response.status < 200 || response.status >= 300) throw failure();
    const payload = JSON.parse(response.body);
    if (payload?.code !== 200) throw failure();
    return payload.data;
  } catch {
    throw failure();
  }
}

const methods = createLyricsMethods(request, codec);
export const search = methods.search;
export const resolveLyrics = ({track}) => methods.resolve({trackId:track.id});
