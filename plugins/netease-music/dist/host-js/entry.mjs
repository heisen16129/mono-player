// plugins/netease-music/manifest.json
var manifest_default = {
  schemaVersion: 1,
  apiVersion: 2,
  id: "org.mono.netease-music",
  name: "\u7F51\u6613\u4E91\u97F3\u4E50",
  version: "1.0.0",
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
        default: "jymaster",
        maxLength: 16,
        options: [
          {
            id: "standard",
            name: "\u6807\u51C6\u97F3\u8D28",
            available: true
          },
          {
            id: "exhigh",
            name: "\u6781\u9AD8\u97F3\u8D28",
            available: true
          },
          {
            id: "lossless",
            name: "\u65E0\u635F\u97F3\u8D28",
            available: true
          },
          {
            id: "hires",
            name: "Hi-Res",
            available: true
          },
          {
            id: "jyeffect",
            name: "\u9AD8\u6E05\u73AF\u7ED5\u58F0",
            available: true
          },
          {
            id: "sky",
            name: "\u6C89\u6D78\u73AF\u7ED5\u58F0",
            available: true
          },
          {
            id: "jymaster",
            name: "\u8D85\u6E05\u6BCD\u5E26",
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
          serviceId: "org.mono.netease-music.music",
          version: "3.0.0"
        },
        {
          serviceId: "org.mono.netease-music.lyrics",
          version: "1.0.0"
        }
      ],
      sourceContracts: {
        "org.mono.netease-music.music": "music",
        "org.mono.netease-music.lyrics": "lyrics"
      }
    }
  ]
};

// plugins/netease-music/entry.mjs
var API = "https://api.bugpk.com/api/163_music";
var qualityOptions = manifest_default.configSchema.fields.defaultQuality.options;
var qualityIds = new Set(qualityOptions.filter((option) => option.available).map((option) => option.id));
function query(values) {
  return Object.entries(values).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
}
async function api(params) {
  const response = JSON.parse(await globalThis.httpRequest(`${API}?${query(params)}`, JSON.stringify({ method: "GET" })));
  if (response.status < 200 || response.status >= 300) throw new Error(`\u7F51\u6613\u4E91\u97F3\u4E50\u8BF7\u6C42\u5931\u8D25\uFF1AHTTP ${response.status}`);
  const payload = JSON.parse(response.body);
  if (payload?.code != null && ![1, 200].includes(Number(payload.code))) throw new Error(payload.message ?? payload.msg ?? "\u7F51\u6613\u4E91\u97F3\u4E50\u63A5\u53E3\u8BF7\u6C42\u5931\u8D25");
  return payload;
}
function stringField(value, keys) {
  for (const key of keys) {
    const item = value?.[key];
    if (typeof item === "string" && item.trim()) return item.trim();
    if (typeof item === "number") return String(item);
  }
  return null;
}
function artistsOf(item) {
  const raw = item.artists ?? item.artist ?? item.singer ?? item.author;
  if (Array.isArray(raw)) {
    const artists = raw.map((value) => typeof value === "string" ? value.trim() : value?.name?.trim()).filter(Boolean);
    if (artists.length) return artists;
  }
  if (typeof raw === "string" && raw.trim()) return raw.split(/[&,/]/u).map((value) => value.trim()).filter(Boolean);
  return ["Unknown Artist"];
}
function seconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return number > 1e3 ? Math.round(number / 1e3) : Math.round(number);
}
function trackOf(item) {
  const id = stringField(item, ["id", "songid"]);
  const title = stringField(item, ["name", "title", "song"]);
  if (!id || !title) return null;
  const artwork = stringField(item, ["picUrl", "pic", "picimg", "cover", "artwork"]);
  return {
    id,
    title,
    artists: artistsOf(item),
    album: stringField(item, ["album", "albumName"]) ?? "",
    duration: seconds(item.duration ?? item.interval),
    sourceRaw: item,
    ...artwork ? { artwork } : {}
  };
}
function searchPage(payload) {
  const data = payload?.data;
  const tracks = Array.isArray(data?.songs) ? data.songs : Array.isArray(data) ? data : [];
  return { tracks, total: Number(data?.total) };
}
function nextOffset(cursor, keyword, limit) {
  if (!cursor) return 0;
  let value;
  try {
    value = JSON.parse(globalThis.decodeBase64Url(cursor));
  } catch {
    throw new Error("\u7F51\u6613\u4E91\u97F3\u4E50\u5206\u9875\u6E38\u6807\u65E0\u6548");
  }
  if (value.query !== globalThis.sha256Hex(keyword) || value.limit !== limit || !Number.isSafeInteger(value.offset) || value.offset < 0) {
    throw new Error("\u7F51\u6613\u4E91\u97F3\u4E50\u5206\u9875\u6E38\u6807\u65E0\u6548");
  }
  return value.offset;
}
async function searchSongs({ keyword, limit, cursor = null }) {
  const queryText = keyword.trim();
  const offset = nextOffset(cursor, queryText, limit);
  const payload = await api({ type: "search", keywords: queryText, limit, offset });
  const { tracks: rows, total } = searchPage(payload);
  const tracks = rows.map(trackOf).filter(Boolean);
  const end = Number.isFinite(total) ? offset + limit >= total : rows.length < limit;
  const nextCursor = end ? null : globalThis.encodeBase64Url(JSON.stringify({ query: globalThis.sha256Hex(queryText), limit, offset: offset + limit }));
  return { tracks, nextCursor };
}
function configQuality(hostConfig) {
  const value = hostConfig?.defaultQuality ?? "jymaster";
  return qualityIds.has(value) ? value : "jymaster";
}
var search = (params) => searchSongs(params);
var qualities = ({ hostConfig, track }) => {
  if (!track?.id) throw new Error("\u7F51\u6613\u4E91\u6B4C\u66F2\u7F3A\u5C11 ID");
  const defaultQuality = configQuality(hostConfig);
  return { options: qualityOptions.map((option) => ({ ...option })), defaultQuality };
};
function playbackItem(payload) {
  const data = payload?.data;
  return Array.isArray(data) ? data[0] : data && typeof data === "object" ? data : payload;
}
function qualityFor(payload, url) {
  if (!payload || typeof payload !== "object") return null;
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const value = qualityFor(item, url);
      if (value) return value;
    }
    return null;
  }
  if (["url", "playUrl", "play_url", "src", "path"].some((key) => payload[key] === url)) {
    for (const key of ["actualQuality", "quality", "level", "br"]) {
      if (payload[key] != null && String(payload[key]).trim()) return String(payload[key]).trim();
    }
  }
  for (const value of Object.values(payload)) {
    const result = qualityFor(value, url);
    if (result) return result;
  }
  return null;
}
async function resolveMusic({ track, qualityId }) {
  if (!track?.id || !qualityIds.has(qualityId)) throw new Error("\u7F51\u6613\u4E91\u64AD\u653E\u53C2\u6570\u65E0\u6548");
  const payload = await api({ type: "url", id: track.id, level: qualityId });
  const item = playbackItem(payload);
  let url = stringField(item, ["url", "playUrl", "src"]);
  if (!url) throw new Error("\u7F51\u6613\u4E91\u97F3\u4E50\u6CA1\u6709\u8FD4\u56DE\u53EF\u64AD\u653E\u5730\u5740");
  const outer = url.match(/music\.163\.com\/song\/media\/outer\/url[^#]*[?&]id=(\d+)/u);
  if (outer) url = `${API}?${query({ type: "url", id: outer[1] })}`;
  const normalized = globalThis.normalizeHttpUrl(url);
  if (!normalized) throw new Error("\u7F51\u6613\u4E91\u97F3\u4E50\u8FD4\u56DE\u7684\u64AD\u653E\u5730\u5740\u65E0\u6548");
  const actualQuality = qualityFor(payload, stringField(item, ["url", "playUrl", "src"]) ?? url) ?? qualityId;
  return {
    url: normalized,
    title: track.title,
    artists: track.artists,
    album: track.album,
    duration: track.duration,
    ...track.artwork ? { artwork: track.artwork } : {},
    quality: { actualQuality, options: qualityOptions.map((option) => ({ ...option })) }
  };
}
async function resolveLyrics({ track }) {
  if (!track?.id) throw new Error("\u7F51\u6613\u4E91\u6B4C\u8BCD\u6B4C\u66F2\u7F3A\u5C11 ID");
  const payload = await api({ type: "lyric", id: track.id });
  const data = payload?.data ?? payload;
  const candidates = [
    ["lrc", ["lrc", "lyric", "lyrics"]],
    ["trans", ["tlyric", "trans", "translation"]],
    ["romalrc", ["romalrc", "roma", "romaji"]],
    ["klyric", ["klyric", "krc", "yrc"]]
  ];
  const lyrics = candidates.flatMap(([format, keys]) => {
    for (const key of keys) {
      const raw = data?.[key];
      const content = typeof raw === "string" ? raw.trim() : typeof raw?.lyric === "string" ? raw.lyric.trim() : "";
      if (content) return [{ format, content }];
    }
    return [];
  });
  return lyrics.length ? { lyrics, defaultFormat: lyrics[0].format } : null;
}
export {
  qualities,
  resolveLyrics,
  resolveMusic,
  search
};
