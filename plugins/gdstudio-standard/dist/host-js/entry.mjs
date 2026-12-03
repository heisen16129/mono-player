// packages/host-js-source/globals.mjs
function createHash() {
  let input;
  return { update(value) {
    input = value;
    return this;
  }, digest() {
    return globalThis.sha256Hex(input);
  } };
}
var URL = class {
  constructor(value) {
    this.base = globalThis.normalizeHttpUrl(String(value));
    if (!this.base) throw new TypeError("Invalid URL");
    this.protocol = this.base.split(":")[0] + ":";
    this.origin = this.base.split("/").slice(0, 3).join("/");
    this.hostname = this.base.split("/")[2];
    this.pathname = this.base.slice(this.origin.length).split(/[?#]/)[0];
    this.hash = this.base.includes("#") ? "#" : "";
    this.params = /* @__PURE__ */ new Map();
    this.searchParams = { set: (key, value2) => this.params.set(key, value2) };
  }
  get search() {
    const query = this.toString().split("#")[0].indexOf("?");
    return query === -1 ? "" : this.toString().split("#")[0].slice(query);
  }
  get href() {
    return this.toString();
  }
  toString() {
    const query = [...this.params].map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
    return query ? this.base + (this.base.includes("?") ? "&" : "?") + query : this.base;
  }
};
var AbortSignal = { timeout: () => void 0, any: () => void 0 };
var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var Bytes = class extends Uint8Array {
  equals(other) {
    return this.length === other.length && this.every((byte, index) => byte === other[index]);
  }
  toString(encoding) {
    if (encoding !== "base64") {
      return decodeURIComponent(Array.from(this, (n) => "%" + n.toString(16).padStart(2, "0")).join(""));
    }
    let result = "";
    for (let i = 0; i < this.length; i += 3) {
      const a = this[i], b = this[i + 1] ?? 0, c = this[i + 2] ?? 0;
      result += alphabet[a >> 2] + alphabet[(a & 3) << 4 | b >> 4];
      result += i + 1 < this.length ? alphabet[(b & 15) << 2 | c >> 6] : "=";
      result += i + 2 < this.length ? alphabet[c & 63] : "=";
    }
    return result;
  }
};
var Buffer = {
  byteLength: (text2) => globalThis.utf8ByteLength(text2),
  from(value, encoding) {
    if (typeof value !== "string") return new Bytes(value);
    return { toString: () => encoding === "base64url" ? globalThis.decodeBase64Url(value) : globalThis.encodeBase64Url(value) };
  },
  concat(chunks, size) {
    const result = new Bytes(size);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }
};

// plugins/gdstudio-standard/identity.mjs
function failure(code = "SERVICE_UNAVAILABLE") {
  return Object.assign(Error("GD source request failed"), { code });
}
var sources = /* @__PURE__ */ new Set(["netease", "joox", "bilibili"]);
function identifier(value) {
  if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value);
  if (typeof value !== "string" || !value.length || value.length > 128 || /[\u0000-\u001f]/u.test(value)) throw failure("INVALID_ARGUMENT");
  return value;
}
function trackId(item) {
  const source = item.source ?? "netease";
  if (!sources.has(source)) throw failure("INVALID_ARGUMENT");
  const id = identifier(item.id), url = identifier(item.url_id ?? id), lyric = identifier(item.lyric_id ?? id);
  const tuple = [source, id, url, lyric];
  if (item.pic_id != null) tuple.push(identifier(item.pic_id));
  const encoded = Buffer.from(JSON.stringify(tuple)).toString("base64url");
  if (encoded.length > 256) throw failure("INVALID_ARGUMENT");
  return encoded;
}
function trackIdentity(encoded) {
  if (typeof encoded !== "string" || encoded.length > 256 || !/^[A-Za-z0-9_-]+$/u.test(encoded)) throw failure("INVALID_ARGUMENT");
  let value;
  try {
    value = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw failure("INVALID_ARGUMENT");
  }
  if (!Array.isArray(value) || ![4, 5].includes(value.length) || !sources.has(value[0])) throw failure("INVALID_ARGUMENT");
  const [source, id, url, lyric, pic] = value;
  if (trackId({ source, id, url_id: url, lyric_id: lyric, pic_id: pic }) !== encoded) throw failure("INVALID_ARGUMENT");
  return pic === void 0 ? { source, id, url, lyric } : { source, id, url, lyric, pic };
}
function cursor(keyword, limit, page) {
  return `${page}:${limit}:${createHash("sha256").update(keyword).digest("hex")}`;
}
function pageNumber(keyword, limit, value) {
  if (value == null) return 1;
  const page = Number(value.split(":")[0]);
  if (!Number.isSafeInteger(page) || page < 2 || page > 1e4 || cursor(keyword, limit, page) !== value) throw failure("INVALID_ARGUMENT");
  return page;
}

// plugins/gdstudio-standard/http.mjs
var API = "https://music-api.gdstudio.xyz/api.php";
var headers = { Referer: "https://music.gdstudio.xyz/", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" };
async function boundedBody(response, maximum, signal) {
  if (!response.body) throw failure();
  const length = response.headers.get("content-length");
  if (length !== null && (!/^\d+$/u.test(length) || Number(length) > maximum)) {
    await response.body.cancel();
    throw failure();
  }
  const reader = response.body.getReader();
  const chunks = [];
  let lengthRead = 0, complete = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        break;
      }
      lengthRead += value.length;
      if (lengthRead > maximum) throw failure();
      chunks.push(value);
    }
    return Buffer.concat(chunks, lengthRead);
  } catch {
    throw failure(signal?.aborted ? "CANCELLED" : "SERVICE_UNAVAILABLE");
  } finally {
    if (!complete) await reader.cancel().catch(() => {
    });
    reader.releaseLock();
  }
}
async function request(fetcher, url, options, signal) {
  if (signal?.aborted) throw failure("CANCELLED");
  try {
    return await fetcher(url, { ...options, headers: { ...headers, ...options?.headers }, signal: AbortSignal.any([AbortSignal.timeout(1e4), ...signal ? [signal] : []]) });
  } catch {
    throw failure(signal?.aborted ? "CANCELLED" : "SERVICE_UNAVAILABLE");
  }
}
async function api(fetcher, parameters, signal) {
  const url = new URL(API);
  for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, String(value));
  const response = await request(fetcher, url, {}, signal);
  if (!response.ok) {
    await response.body?.cancel();
    throw failure();
  }
  const bytes = await boundedBody(response, 1024 * 1024, signal);
  if (signal?.aborted) throw failure("CANCELLED");
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw failure();
  }
}
function mediaUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw failure();
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname || url.hash) throw failure();
  return url.href;
}

// plugins/gdstudio-standard/covers.mjs
async function coverUrl(fetcher, trackId2, call = {}) {
  const identity = trackIdentity(trackId2);
  if (!identity.pic) throw failure("NOT_FOUND");
  const url = new URL(API);
  for (const [key, value] of Object.entries({ types: "pic", source: identity.source, id: identity.pic, size: 300 })) url.searchParams.set(key, String(value));
  const response = await request(fetcher, url, {}, call.signal);
  if (!response.ok) {
    await response.body?.cancel();
    throw failure();
  }
  const text2 = (await boundedBody(response, 16384, call.signal)).toString("utf8").trim();
  let parsed;
  try {
    parsed = JSON.parse(text2);
  } catch {
    parsed = text2;
  }
  return mediaUrl(typeof parsed === "string" ? parsed : parsed?.url ?? parsed?.data?.url ?? parsed?.data);
}
async function optionalCoverUrl(fetcher, trackId2, call = {}) {
  try {
    return await coverUrl(fetcher, trackId2, call);
  } catch (error) {
    if (call.signal?.aborted || error.code === "CANCELLED") throw error;
    return null;
  }
}

// plugins/gdstudio-standard/manifest.json
var manifest_default = {
  schemaVersion: 1,
  apiVersion: 2,
  id: "org.mono.gdstudio",
  name: "GD\u97F3\u4E50\u53F0",
  version: "2.3.2",
  minHostVersion: "0.1.0",
  dataVersion: 1,
  permissions: [
    "runtime.host-js.execute",
    "config.read"
  ],
  configSchema: {
    fields: {
      defaultQuality: {
        type: "string",
        title: "\u9ED8\u8BA4\u97F3\u8D28",
        default: "320",
        maxLength: 3,
        options: [
          {
            id: "128",
            name: "\u6807\u51C6\u97F3\u8D28",
            available: true
          },
          {
            id: "192",
            name: "\u8F83\u9AD8\u97F3\u8D28",
            available: true
          },
          {
            id: "320",
            name: "\u9AD8\u97F3\u8D28",
            available: true
          },
          {
            id: "740",
            name: "\u65E0\u635F\u97F3\u8D28",
            available: false
          },
          {
            id: "999",
            name: "\u6700\u9AD8\u97F3\u8D28",
            available: false
          }
        ]
      }
    }
  },
  modules: [
    {
      id: "service",
      runtime: "host-js",
      entry: "entry.mjs",
      required: true,
      provides: [
        {
          serviceId: "org.mono.gdstudio.music",
          version: "3.0.0"
        },
        {
          serviceId: "org.mono.gdstudio.lyrics",
          version: "1.0.0"
        },
        {
          serviceId: "org.mono.gdstudio.covers",
          version: "1.0.0"
        }
      ],
      sourceContracts: {
        "org.mono.gdstudio.music": "music",
        "org.mono.gdstudio.lyrics": "lyrics-companion",
        "org.mono.gdstudio.covers": "covers"
      }
    }
  ]
};

// plugins/gdstudio-standard/adapter.mjs
var qualities = manifest_default.configSchema.fields.defaultQuality.options;
var availableQuality = (id) => qualities.some((option) => option.id === id && option.available);
function text(value) {
  if (typeof value !== "string" || /[\u0000-\u001f]/u.test(value)) throw failure();
  return value;
}
function project(item) {
  const artists = Array.isArray(item.artist) ? item.artist.map((item2) => typeof item2 === "string" ? item2 : item2?.name) : typeof item.artist === "string" ? [item.artist] : [];
  return { id: trackId(item), title: text(item.name ?? item.title ?? "Unknown Track"), artists: artists.map(text), album: text(item.album ?? ""), duration: null };
}
function resolvedItem(payload) {
  if (typeof payload?.url === "string") return payload;
  if (typeof payload?.data?.url === "string") return payload.data;
  throw failure();
}
function createProvider({ fetcher = globalThis.fetch, getConfig = async () => ({ defaultQuality: "320" }) } = {}) {
  async function search2({ keyword, limit, cursor: continuation }, call = {}) {
    const page = pageNumber(keyword, limit, continuation), count = Math.min(limit, 30);
    const payload = await api(fetcher, { types: "search", source: "netease", name: keyword, count, pages: page }, call.signal);
    const items = Array.isArray(payload) ? payload : payload?.data;
    if (!Array.isArray(items) || items.length > count) throw failure();
    const tracks = items.map(project);
    if (Buffer.byteLength(JSON.stringify(tracks)) > 56 * 1024) throw failure();
    return { tracks, nextCursor: items.length === count ? cursor(keyword, limit, page + 1) : null };
  }
  return {
    music: {
      search: search2,
      async qualities({ trackId: trackId2 }) {
        trackIdentity(trackId2);
        const configured = (await getConfig()).defaultQuality ?? "320";
        if (!qualities.some((option) => option.id === configured && option.available)) throw failure();
        return { options: qualities.map((option) => ({ ...option })), defaultQuality: configured };
      },
      async resolve({ trackId: trackId2, qualityId, sourceRaw }, call = {}) {
        const identity = trackIdentity(trackId2);
        if (!availableQuality(qualityId)) throw failure("INVALID_ARGUMENT");
        const payload = resolvedItem(await api(fetcher, { types: "url", source: identity.source, id: identity.url, br: qualityId }, call.signal));
        const actual = payload.actualQuality ?? payload.quality ?? payload.level ?? payload.br;
        if (String(actual) !== qualityId) throw failure();
        return { artwork: typeof sourceRaw?.artwork === "string" ? mediaUrl(sourceRaw.artwork) : await optionalCoverUrl(fetcher, trackId2, call), url: mediaUrl(payload.url), quality: { actualQuality: String(actual), options: qualities.map((option) => ({ ...option })) } };
      }
    },
    lyrics: {
      search: search2,
      async resolve({ trackId: trackId2 }, call = {}) {
        const identity = trackIdentity(trackId2);
        const payload = await api(fetcher, { types: "lyric", source: identity.source, id: identity.lyric }, call.signal);
        const lyrics = [];
        for (const [key, format] of [["lyric", "lrc"], ["tlyric", "trans"]]) {
          const content = payload?.[key];
          if (typeof content !== "string" || !content.trim()) continue;
          if (Array.from(content).length > 12288 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(content)) throw failure();
          lyrics.push({ format, content });
        }
        if (!lyrics.length) return null;
        if (lyrics.reduce((size, item) => size + Buffer.byteLength(item.content), 0) > 48 * 1024) throw failure();
        return { lyrics, defaultFormat: lyrics[0].format };
      }
    },
    close: () => {
    }
  };
}

// packages/host-js-source/fetch.mjs
async function fetchWithHeaders(url, options = {}) {
  const { method = "GET", headers: headers2 = {}, body } = options;
  if (body !== void 0 && typeof body !== "string") throw new TypeError("HTTP request body must be a string");
  const { status, bytes, headers: responseHeaders = {} } = JSON.parse(await globalThis.httpRequest(String(url), JSON.stringify({
    method,
    headers: headers2,
    body,
    binary: true
  })));
  let pending = true;
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name) => responseHeaders[String(name).toLowerCase()] ?? null },
    body: {
      async cancel() {
        pending = false;
      },
      getReader() {
        return {
          async read() {
            if (!pending) return { done: true };
            pending = false;
            return { done: false, value: bytes };
          },
          async cancel() {
            pending = false;
          },
          releaseLock() {
          }
        };
      }
    }
  };
}

// plugins/gdstudio-standard/host-entry.mjs
var provider = createProvider({ fetcher: fetchWithHeaders });
var search = (params) => provider.music.search(params);
var qualities2 = ({ hostConfig = {}, track }) => createProvider({ fetcher: fetchWithHeaders, getConfig: async () => hostConfig }).music.qualities({ trackId: track.id });
var resolveMusic = ({ track, qualityId }) => provider.music.resolve({ trackId: track.id, qualityId, sourceRaw: { ...track.sourceRaw, artwork: track.artwork ?? track.sourceRaw?.artwork } });
var resolveLyrics = ({ track }) => provider.lyrics.resolve({ trackId: track.id });
async function resolveCover({ track }) {
  const url = track.artwork ?? await optionalCoverUrl(fetchWithHeaders, track.id);
  return url ? { url } : null;
}
export {
  qualities2 as qualities,
  resolveCover,
  resolveLyrics,
  resolveMusic,
  search
};
