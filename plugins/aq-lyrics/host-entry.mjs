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
    if (response.status < 200 || response.status >= 300) throw new Error(`歌词接口 HTTP ${response.status}`);
    const payload = JSON.parse(response.body);
    if (payload?.code !== 200) throw new Error(`歌词接口错误 ${payload?.code ?? 'unknown'}: ${payload?.message ?? payload?.msg ?? '未提供错误说明'}`);
    return payload.data;
  } catch (error) {
    throw new Error(`阿Q歌词请求 ${path} 失败: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const methods = createLyricsMethods(request, codec);
export const search = methods.search;
export const resolveLyrics = ({track}) => methods.resolve({sourceRaw:track.sourceRaw});
