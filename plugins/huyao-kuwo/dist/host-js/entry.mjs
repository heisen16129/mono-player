// packages/host-js-source/globals.mjs
var process = { stderr: { write: (text2) => globalThis.writeDiagnostic(text2.trimEnd()) } };
var randomUUID = () => globalThis.randomUuid();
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

// plugins/huyao-kuwo/manifest.json
var manifest_default = {
  schemaVersion: 1,
  apiVersion: 2,
  id: "org.mono.huyao-kuwo",
  name: "\u72D0\u5996\u9177\u6211",
  version: "2.3.1",
  minHostVersion: "0.1.0",
  dataVersion: 1,
  permissions: [
    "runtime.host-js.execute",
    "config.read"
  ],
  configSchema: {
    fields: {
      apiKey: {
        type: "string",
        title: "\u63A5\u53E3\u5BC6\u94A5",
        default: "",
        maxLength: 512
      },
      defaultQuality: {
        type: "string",
        title: "\u9ED8\u8BA4\u97F3\u8D28",
        default: "lossless",
        maxLength: 16,
        options: [
          {
            id: "Standard",
            name: "\u6807\u51C6 128 kbps",
            available: true
          },
          {
            id: "exhigh",
            name: "\u9AD8\u54C1\u8D28 192 kbps",
            available: true
          },
          {
            id: "SQ",
            name: "\u8D85\u9AD8\u54C1\u8D28 320 kbps",
            available: true
          },
          {
            id: "lossless",
            name: "\u65E0\u635F",
            available: true
          },
          {
            id: "hires",
            name: "\u9AD8\u89E3\u6790",
            available: true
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
          serviceId: "org.mono.huyao-kuwo.music",
          version: "3.0.0"
        },
        {
          serviceId: "org.mono.huyao-kuwo.lyrics",
          version: "1.0.0"
        },
        {
          serviceId: "org.mono.huyao-kuwo.covers",
          version: "1.0.0"
        }
      ],
      sourceContracts: {
        "org.mono.huyao-kuwo.music": "music",
        "org.mono.huyao-kuwo.lyrics": "lyrics-companion",
        "org.mono.huyao-kuwo.covers": "covers"
      }
    }
  ]
};

// plugins/huyao-kuwo/diagnostics.mjs
var sensitive = /^(key|apiKey|token|accessToken|authorization|cookie|password|secret|signature|sign|sig)$/iu;
function clean(value, secrets) {
  if (typeof value === "string") {
    let result = value;
    for (const secret of secrets) if (secret) result = result.split(secret).join("[REDACTED]");
    if (/^https?:\/\//iu.test(result)) {
      try {
        const url = new URL(result);
        return `${url.origin}${url.pathname}${url.search ? "?[REDACTED]" : ""}`;
      } catch {
      }
    }
    return result;
  }
  if (Array.isArray(value)) return value.map((item) => clean(item, secrets));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sensitive.test(key) ? "[REDACTED]" : clean(item, secrets)]));
  return value;
}
function log(event, data, secrets = []) {
  try {
    process.stderr.write(`[huyao-kuwo] ${JSON.stringify({ event, ...clean(data, secrets) })}
`);
  } catch {
  }
}

// plugins/huyao-kuwo/http.mjs
function failure(code = "SERVICE_UNAVAILABLE") {
  return Object.assign(new Error(code), { code });
}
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
async function request(fetcher2, url, options, signal) {
  if (signal?.aborted) throw failure("CANCELLED");
  const requestId = randomUUID(), started = Date.now();
  log("http.request", { requestId, method: options?.method ?? "GET", url: String(url) });
  try {
    const response = await fetcher2(url, { ...options, headers: { ...options?.headers }, signal: AbortSignal.any([AbortSignal.timeout(1e4), ...signal ? [signal] : []]) });
    log("http.response", { requestId, status: response.status, elapsedMs: Date.now() - started, contentType: response.headers.get("content-type"), contentLength: response.headers.get("content-length") });
    return response;
  } catch {
    log("http.error", { requestId, elapsedMs: Date.now() - started, aborted: !!signal?.aborted });
    throw failure(signal?.aborted ? "CANCELLED" : "SERVICE_UNAVAILABLE");
  }
}
function mediaUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw failure();
  }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || !url.hostname || url.hash) throw failure();
  return url.href;
}

// plugins/huyao-kuwo/adapter.mjs
var API = "https://api.yaohud.cn/api/music/kuwo";
var qualities = manifest_default.configSchema.fields.defaultQuality.options;
function text(value, max = 1024) {
  const s = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  if (s.length > max || /[\u0000-\u001f]/u.test(s)) {
    log("text.invalid", { type: typeof value, value, max, length: s.length });
    throw failure();
  }
  return s;
}
function artwork(value) {
  try {
    return typeof value === "string" && value.trim() ? mediaUrl(text(value.trim(), 2048)) : null;
  } catch {
    return null;
  }
}
function identity(id) {
  try {
    const v = JSON.parse(Buffer.from(id, "base64url").toString());
    if (Object.keys(v).sort().join(",") !== "id,title" || !text(v.id, 64) || !text(v.title, 100)) throw Error();
    return v;
  } catch {
    throw failure("INVALID_ARGUMENT");
  }
}
function createProvider({ fetcher: fetcher2 = globalThis.fetch, getConfig } = {}) {
  let active2 = true;
  let resolvedDetail = null;
  const check = (signal) => {
    if (!active2 || signal?.aborted) throw failure("CANCELLED");
  };
  async function api(parameters, call = {}) {
    check(call.signal);
    const config = await getConfig();
    const key = text(config.apiKey, 512).trim();
    if (!key) throw new Error("\u8BF7\u5148\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u586B\u5199\u72D0\u5996\u63A5\u53E3\u5BC6\u94A5");
    const url = new URL(API);
    for (const [k, v] of Object.entries({ key, ...parameters })) url.searchParams.set(k, String(v));
    const requestId = randomUUID(), started = Date.now();
    log("api.request", { requestId, method: "GET", endpoint: API, params: parameters }, [key]);
    try {
      const response = await request(fetcher2, url, {}, call.signal);
      const bytes = await boundedBody(response, 2 * 1024 * 1024, call.signal);
      check(call.signal);
      let data;
      try {
        data = JSON.parse(bytes.toString("utf8"));
      } catch {
        log("api.response", { requestId, status: response.status, elapsedMs: Date.now() - started, body: bytes.toString("utf8") }, [key]);
        throw failure();
      }
      log("api.response", { requestId, status: response.status, elapsedMs: Date.now() - started, body: data }, [key]);
      if (!response.ok) throw failure();
      if (data.code !== 200) throw new Error(text(data.msg) || "\u72D0\u5996\u63A5\u53E3\u8BF7\u6C42\u5931\u8D25");
      return data;
    } catch (error) {
      log("api.error", { requestId, elapsedMs: Date.now() - started, code: error?.code ?? "SERVICE_FAILED", aborted: !!call.signal?.aborted }, [key]);
      throw error;
    }
  }
  async function search2({ keyword, limit, cursor }, call = {}) {
    if (typeof keyword !== "string" || !keyword.trim() || keyword.length > 256 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw failure("INVALID_ARGUMENT");
    const queryHash = createHash("sha256").update(keyword).digest("hex");
    let page = 1;
    if (cursor) {
      try {
        const c = JSON.parse(Buffer.from(cursor, "base64url").toString());
        if (c.queryHash !== queryHash || c.limit !== limit || !Number.isInteger(c.page) || c.page < 1 || c.page > 100) throw Error();
        page = c.page;
      } catch {
        throw failure("INVALID_ARGUMENT");
      }
    }
    const payload = await api({ msg: keyword, g: page * limit }, call);
    if (!Array.isArray(payload.data?.songs)) throw failure();
    const songs = payload.data.songs.slice((page - 1) * limit, page * limit);
    const tracks = songs.flatMap((song) => {
      const id = text(song.rid, 64), title = text(song.name);
      if (!id || !title) return [];
      const fallbackTitle = Array.from(title).slice(0, 100);
      let encoded = Buffer.from(JSON.stringify({ id, title: fallbackTitle.join("") })).toString("base64url");
      while ((encoded.length > 256 || fallbackTitle.join("").length > 100) && fallbackTitle.length > 1) {
        fallbackTitle.pop();
        encoded = Buffer.from(JSON.stringify({ id, title: fallbackTitle.join("") })).toString("base64url");
      }
      if (encoded.length > 256) return [];
      return [{ id: encoded, title, artists: [text(song.singer || "\u672A\u77E5\u6B4C\u624B", Infinity)], album: text(song.album), duration: null, artwork: artwork(song.image), sourceRaw: song }];
    });
    if (Buffer.byteLength(JSON.stringify(tracks)) > 56 * 1024) throw failure();
    return { tracks, nextCursor: songs.length === limit && page < 100 ? Buffer.from(JSON.stringify({ queryHash, limit, page: page + 1 })).toString("base64url") : null };
  }
  async function sourceRaw(trackId, quality, call, candidate) {
    const id = identity(trackId);
    if (candidate && String(candidate.rid) !== id.id) throw failure("INVALID_ARGUMENT");
    const payload = await api({ msg: candidate?.name ?? id.title, action: "song", id: candidate?.rid ?? id.id, size: quality }, call);
    resolvedDetail = { trackId, payload };
    return payload;
  }
  async function defaultQuality() {
    const q = (await getConfig()).defaultQuality ?? "lossless";
    if (!qualities.some((option) => option.id === q && option.available)) throw failure("INVALID_ARGUMENT");
    return q;
  }
  return {
    async resolveCover(track) {
      if (track.artwork) return { url: mediaUrl(track.artwork) };
      const payload = await sourceRaw(track.id, await defaultQuality(), {}, track.sourceRaw);
      const url = artwork(payload.data?.picture);
      return url ? { url } : null;
    },
    music: {
      search: search2,
      async qualities({ trackId }) {
        identity(trackId);
        return { options: qualities.map((option) => ({ ...option })), defaultQuality: await defaultQuality() };
      },
      async resolve({ trackId, qualityId, sourceRaw: candidate }, call = {}) {
        if (!qualities.some((option) => option.id === qualityId && option.available)) throw failure("INVALID_ARGUMENT");
        const payload = await sourceRaw(trackId, qualityId, call, candidate);
        const data = payload.data ?? {};
        const singer = candidate?.singer ?? data.artist ?? data.songname;
        const duration = Number(data.duration);
        return { url: mediaUrl(data.vipmusic?.url), quality: { actualQuality: qualityId, options: qualities.map((option) => ({ ...option })) }, title: text(candidate?.name ?? identity(trackId).title), artists: typeof singer === "string" ? [singer] : null, album: typeof candidate?.album === "string" ? candidate.album : typeof data.album === "string" ? data.album : null, duration: data.duration != null && Number.isFinite(duration) && duration >= 0 ? duration : null, artwork: artwork(data.picture) };
      }
    },
    lyrics: { search: search2, async resolve({ trackId, sourceRaw: candidate }, call = {}) {
      check(call.signal);
      identity(trackId);
      if (candidate && String(candidate.rid) !== identity(trackId).id) throw failure("INVALID_ARGUMENT");
      const payload = resolvedDetail?.trackId === trackId ? resolvedDetail.payload : await sourceRaw(trackId, await defaultQuality(), call, candidate);
      const content = payload.data?.lyric?.lrc;
      if (typeof content !== "string" || !content.trim()) return null;
      const trimmed = content.trim();
      if (Array.from(trimmed).length > 12288 || Buffer.byteLength(trimmed) > 48 * 1024) throw failure();
      return { defaultFormat: "lrc", lyrics: [{ format: "lrc", content: trimmed }] };
    } },
    close() {
      active2 = false;
      resolvedDetail = null;
    }
  };
}

// packages/host-js-source/fetch.mjs
var fetcher = (url, options) => fetchWithHeaders(url, options);
async function fetchWithHeaders(url, options = {}) {
  const { method = "GET", headers = {}, body } = options;
  if (body !== void 0 && typeof body !== "string") throw new TypeError("HTTP request body must be a string");
  const { status, bytes, headers: responseHeaders = {} } = JSON.parse(await globalThis.httpRequest(String(url), JSON.stringify({
    method,
    headers,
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

// plugins/huyao-kuwo/host-entry.mjs
var active;
function provider(config = {}) {
  if (!active || active.config.apiKey !== config.apiKey || active.config.defaultQuality !== config.defaultQuality) {
    active = { config, service: createProvider({ fetcher, getConfig: async () => config }) };
  }
  return active.service;
}
var search = ({ hostConfig, ...params }) => provider(hostConfig).music.search(params);
var qualities2 = ({ hostConfig, track }) => provider(hostConfig).music.qualities({ trackId: track.id });
var resolveMusic = ({ hostConfig, track, qualityId }) => provider(hostConfig).music.resolve({ trackId: track.id, sourceRaw: track.sourceRaw, qualityId });
var resolveLyrics = ({ hostConfig, track }) => provider(hostConfig).lyrics.resolve({ trackId: track.id, sourceRaw: track.sourceRaw });
var resolveCover = ({ hostConfig, track }) => provider(hostConfig).resolveCover(track);
export {
  qualities2 as qualities,
  resolveCover,
  resolveLyrics,
  resolveMusic,
  search
};
