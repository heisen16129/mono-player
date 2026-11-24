// plugins/aq-lyrics/http.mjs
function failure(code = "SERVICE_UNAVAILABLE") {
  return Object.assign(new Error(code), { code });
}

// plugins/aq-lyrics/model.mjs
function text(value, max = 1024) {
  const result = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  if (Array.from(result).length > max || /[\u0000-\u001f]/u.test(result)) throw failure();
  return result;
}
function trackId(song, codec2) {
  const id = text(song.id, 128), mid = text(song.mid ?? song.songmid, 128);
  if (!id && !mid) throw failure();
  const value = codec2.encode(JSON.stringify(id ? { id } : { mid }));
  if (value.length > 256) throw failure();
  return value;
}
function identity(value, codec2) {
  try {
    if (typeof value !== "string" || value.length > 256 || !/^[A-Za-z0-9_-]+$/.test(value)) throw Error();
    const obj = JSON.parse(codec2.decode(value));
    const keys = Object.keys(obj);
    if (keys.length !== 1 || !["id", "mid"].includes(keys[0]) || typeof obj[keys[0]] !== "string" || !text(obj[keys[0]], 128)) throw Error();
    return obj;
  } catch {
    throw failure("INVALID_ARGUMENT");
  }
}
function duration(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d+)\s*(?:分|:)\s*(\d+)秒?$/.exec(value.trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return Number.isSafeInteger(seconds) && seconds <= 900719925474099e-2 ? seconds : null;
}
function artwork(value, codec2) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    return value.length > 4096 ? null : codec2.artwork(value);
  } catch {
    return null;
  }
}
function project(song, codec2) {
  return { id: trackId(song, codec2), title: text(song.song), artists: song.singer ? [text(song.singer, 256)] : [], album: text(song.album), artwork: artwork(song.cover, codec2), duration: duration(song.interval) };
}
function lyrics(data, codec2) {
  if (data == null) return null;
  if (typeof data !== "object" || Array.isArray(data)) throw failure();
  const items = [];
  for (const format of ["lrc", "trans", "yrc"]) {
    const raw = data[format];
    if (typeof raw !== "string" || !raw.trim()) continue;
    const content = raw.trim();
    if (Array.from(content).length > 12288 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(content)) throw failure();
    items.push({ format, content });
  }
  if (!items.length) return null;
  const result = { lyrics: items, defaultFormat: items.some((v) => v.format === "yrc") ? "yrc" : items.some((v) => v.format === "lrc") ? "lrc" : "trans" };
  if (codec2.byteLength(JSON.stringify(result)) > 56 * 1024) throw failure();
  return result;
}

// plugins/aq-lyrics/provider.mjs
function createLyricsMethods(api, codec2) {
  return {
    async search({ keyword, limit, cursor }, call = {}) {
      if (typeof keyword !== "string" || !keyword.trim() || Array.from(keyword).length > 256 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw failure("INVALID_ARGUMENT");
      const hash = codec2.sha256(keyword);
      let page = 1;
      const count = Math.min(limit, 60);
      if (cursor) {
        try {
          if (typeof cursor !== "string" || cursor.length > 512) throw Error();
          const value = JSON.parse(codec2.decode(cursor));
          if (value.hash !== hash || value.limit !== limit || !Number.isSafeInteger(value.page) || value.page < 1 || value.page > 1e4) throw Error();
          page = value.page;
        } catch {
          throw failure("INVALID_ARGUMENT");
        }
      }
      const songs = await api("search/song", { word: keyword.trim(), page, num: count }, call);
      if (!Array.isArray(songs) || songs.length > count) throw failure();
      const tracks = songs.map((song) => project(song, codec2));
      const result = { tracks, nextCursor: songs.length === count && page < 1e4 ? codec2.encode(JSON.stringify({ hash, limit, page: page + 1 })) : null };
      if (codec2.byteLength(JSON.stringify(result)) > 56 * 1024) throw failure();
      return result;
    },
    async resolve({ trackId: trackId2 }, call = {}) {
      return lyrics(await api("lyric", identity(trackId2, codec2), call), codec2);
    }
  };
}

// plugins/aq-lyrics/host-entry.mjs
var apiRoot = "https://api.vkeys.cn/v2/music/tencent/";
var codec = {
  encode: (text2) => globalThis.encodeBase64Url(text2),
  decode: (text2) => globalThis.decodeBase64Url(text2),
  sha256: (text2) => globalThis.sha256Hex(text2),
  byteLength: (text2) => globalThis.utf8ByteLength(text2),
  artwork: (text2) => globalThis.normalizeHttpUrl(text2)
};
async function request(path, params) {
  const query = Object.entries(params).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  try {
    const response = JSON.parse(await globalThis.httpRequest(`${apiRoot}${path}?${query}`, JSON.stringify({ method: "GET" })));
    if (response.status < 200 || response.status >= 300) throw failure();
    const payload = JSON.parse(response.body);
    if (payload?.code !== 200) throw failure();
    return payload.data;
  } catch {
    throw failure();
  }
}
var methods = createLyricsMethods(request, codec);
var search = methods.search;
var resolveLyrics = ({ track }) => methods.resolve({ trackId: track.id });
export {
  resolveLyrics,
  search
};
