const API = 'https://api.bugpk.com/api/163_music';
const qualityOptions = [
  ['standard', '标准音质'], ['exhigh', '极高音质'], ['lossless', '无损音质'],
  ['hires', 'Hi-Res'], ['jyeffect', '高清环绕声'], ['sky', '沉浸环绕声'], ['jymaster', '超清母带'],
];
const qualityIds = new Set(qualityOptions.map(([id]) => id));

function query(values) {
  return Object.entries(values).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
}

async function api(params) {
  const response = JSON.parse(await globalThis.httpRequest(`${API}?${query(params)}`, JSON.stringify({method: 'GET'})));
  if (response.status < 200 || response.status >= 300) throw new Error(`网易云音乐请求失败：HTTP ${response.status}`);
  const payload = JSON.parse(response.body);
  if (payload?.code != null && ![1, 200].includes(Number(payload.code))) throw new Error(payload.message ?? payload.msg ?? '网易云音乐接口请求失败');
  return payload;
}

function stringField(value, keys) {
  for (const key of keys) {
    const item = value?.[key];
    if (typeof item === 'string' && item.trim()) return item.trim();
    if (typeof item === 'number') return String(item);
  }
  return null;
}

function artistsOf(item) {
  const raw = item.artists ?? item.artist ?? item.singer ?? item.author;
  if (Array.isArray(raw)) {
    const artists = raw.map(value => typeof value === 'string' ? value.trim() : value?.name?.trim()).filter(Boolean);
    if (artists.length) return artists;
  }
  if (typeof raw === 'string' && raw.trim()) return raw.split(/[&,/]/u).map(value => value.trim()).filter(Boolean);
  return ['Unknown Artist'];
}

function seconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return number > 1000 ? Math.round(number / 1000) : Math.round(number);
}

function trackOf(item) {
  const id = stringField(item, ['id', 'songid']);
  const title = stringField(item, ['name', 'title', 'song']);
  if (!id || !title) return null;
  const artwork = stringField(item, ['picUrl', 'pic', 'picimg', 'cover', 'artwork']);
  return {
    id,
    title,
    artists: artistsOf(item),
    album: stringField(item, ['album', 'albumName']) ?? '',
    duration: seconds(item.duration ?? item.interval),
    ...(artwork ? {artwork} : {}),
  };
}

function searchPage(payload) {
  const data = payload?.data;
  const tracks = Array.isArray(data?.songs) ? data.songs : Array.isArray(data) ? data : [];
  return {tracks, total: Number(data?.total)};
}

function nextOffset(cursor, keyword, limit) {
  if (!cursor) return 0;
  let value;
  try { value = JSON.parse(globalThis.decodeBase64Url(cursor)); } catch { throw new Error('网易云音乐分页游标无效'); }
  if (value.query !== globalThis.sha256Hex(keyword) || value.limit !== limit || !Number.isSafeInteger(value.offset) || value.offset < 0) {
    throw new Error('网易云音乐分页游标无效');
  }
  return value.offset;
}

async function searchSongs({keyword, limit, cursor = null}) {
  const queryText = keyword.trim();
  const offset = nextOffset(cursor, queryText, limit);
  const payload = await api({type: 'search', keywords: queryText, limit, offset});
  const {tracks: rows, total} = searchPage(payload);
  const tracks = rows.map(trackOf).filter(Boolean);
  const end = Number.isFinite(total) ? offset + limit >= total : rows.length < limit;
  const nextCursor = end ? null : globalThis.encodeBase64Url(JSON.stringify({query: globalThis.sha256Hex(queryText), limit, offset: offset + limit}));
  return {tracks, nextCursor};
}

function configQuality(hostConfig) {
  const value = hostConfig?.defaultQuality ?? 'jymaster';
  return qualityIds.has(value) ? value : 'jymaster';
}

export const search = params => searchSongs(params);
export const qualities = ({hostConfig, track}) => {
  if (!track?.id) throw new Error('网易云歌曲缺少 ID');
  const defaultQuality = configQuality(hostConfig);
  return {options: qualityOptions.map(([id, name]) => ({id, name, available: true})), defaultQuality};
};

function playbackItem(payload) {
  const data = payload?.data;
  return Array.isArray(data) ? data[0] : data && typeof data === 'object' ? data : payload;
}

function qualityFor(payload, url) {
  if (!payload || typeof payload !== 'object') return null;
  if (Array.isArray(payload)) {
    for (const item of payload) { const value = qualityFor(item, url); if (value) return value; }
    return null;
  }
  if (['url', 'playUrl', 'play_url', 'src', 'path'].some(key => payload[key] === url)) {
    for (const key of ['actualQuality', 'quality', 'level', 'br']) {
      if (payload[key] != null && String(payload[key]).trim()) return String(payload[key]).trim();
    }
  }
  for (const value of Object.values(payload)) { const result = qualityFor(value, url); if (result) return result; }
  return null;
}

export async function resolveMusic({track, qualityId}) {
  if (!track?.id || !qualityIds.has(qualityId)) throw new Error('网易云播放参数无效');
  const payload = await api({type: 'url', id: track.id, level: qualityId});
  const item = playbackItem(payload);
  let url = stringField(item, ['url', 'playUrl', 'src']);
  if (!url) throw new Error('网易云音乐没有返回可播放地址');
  const outer = url.match(/music\.163\.com\/song\/media\/outer\/url[^#]*[?&]id=(\d+)/u);
  if (outer) url = `${API}?${query({type: 'url', id: outer[1]})}`;
  const normalized = globalThis.normalizeHttpUrl(url);
  if (!normalized) throw new Error('网易云音乐返回的播放地址无效');
  const actualQuality = qualityFor(payload, stringField(item, ['url', 'playUrl', 'src']) ?? url) ?? qualityId;
  return {
    url: normalized,
    title: track.title,
    artists: track.artists,
    album: track.album,
    duration: track.duration,
    ...(track.artwork ? {artwork: track.artwork} : {}),
    quality: {actualQuality, options: qualityOptions.map(([id, name]) => ({id, name, available: true}))},
  };
}

export async function resolveLyrics({track}) {
  if (!track?.id) throw new Error('网易云歌词歌曲缺少 ID');
  const payload = await api({type: 'lyric', id: track.id});
  const data = payload?.data ?? payload;
  const candidates = [
    ['lrc', ['lrc', 'lyric', 'lyrics']], ['trans', ['tlyric', 'trans', 'translation']],
    ['romalrc', ['romalrc', 'roma', 'romaji']], ['klyric', ['klyric', 'krc', 'yrc']],
  ];
  const lyrics = candidates.flatMap(([format, keys]) => {
    for (const key of keys) {
      const raw = data?.[key];
      const content = typeof raw === 'string' ? raw.trim() : typeof raw?.lyric === 'string' ? raw.lyric.trim() : '';
      if (content) return [{format, content}];
    }
    return [];
  });
  return lyrics.length ? {lyrics, defaultFormat: lyrics[0].format} : null;
}
