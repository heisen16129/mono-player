function mediaUrl(value) {
  if (typeof value !== 'string' || !globalThis.normalizeHttpUrl(value)) throw new Error('来源没有返回有效的 HTTP 地址');
  return value;
}

export function createProvider(upstream, manifest) {
  const field = manifest.configSchema.fields.defaultQuality;
  const options = field.options;
  function rawTrack(track) {
    if (!track?.sourceRaw || typeof track.sourceRaw !== 'object') throw new Error('缺少歌曲 sourceRaw，请重新搜索');
    return track.sourceRaw;
  }
  function qualityId(hostConfig) {
    const id = hostConfig?.defaultQuality ?? field.default;
    if (!options.some(option => option.id === id && option.available)) throw new Error(`不可用的音质：${id}`);
    return id;
  }
  function toTrack(item) {
    const id = item.id;
    if (id === undefined || id === null || String(id) === '') throw new Error('搜索结果缺少歌曲 ID');
    const duration = Number(item.duration);
    return {
      id: String(id), title: String(item.title ?? ''),
      artists: Array.isArray(item.artist) ? item.artist.map(String) : (item.artist ? [String(item.artist)] : []),
      album: String(item.album ?? ''),
      duration: item.duration != null && Number.isFinite(duration) && duration >= 0 ? duration : null,
      artwork: item.artwork || null, sourceRaw: item,
    };
  }
  return {
    async search({ keyword, limit, cursor }) {
      const query = globalThis.sha256Hex(keyword);
      let page = 1, offset = 0;
      if (cursor) {
        const position = JSON.parse(cursor);
        if (position.query !== query || !Number.isInteger(position.page) || position.page < 1 || !Number.isInteger(position.offset) || position.offset < 0) {
          throw new Error('无效的搜索分页参数');
        }
        ({ page, offset } = position);
      }
      const result = await upstream.search(keyword, page, 'music');
      if (!Array.isArray(result?.data)) throw new Error('来源搜索返回格式无效');
      const items = result.data.slice(offset, offset + limit);
      const nextOffset = offset + items.length;
      const next = nextOffset < result.data.length ? { page, offset: nextOffset }
        : result.isEnd || result.data.length === 0 ? null : { page: page + 1, offset: 0 };
      return { tracks: items.map(toTrack), nextCursor: next ? JSON.stringify({ query, ...next }) : null };
    },
    qualities({ hostConfig }) { return { options, defaultQuality: qualityId(hostConfig) }; },
    async resolveMusic({ track, qualityId: requested, hostConfig }) {
      const selected = requested ?? qualityId(hostConfig);
      if (!options.some(option => option.id === selected && option.available)) throw new Error(`不可用的音质：${selected}`);
      const result = await upstream.getMediaSource(rawTrack(track), selected === 'auto' ? 'standard' : selected);
      const url = mediaUrl(result?.url);
      // OneMusic can fall back to another quality/provider without metadata.
      // Report an identifiable returned bitrate; otherwise use the honest auto label.
      const bitrate = /(?:bitrate[=$]|[?&]br=)(\d+)/iu.exec(url)?.[1];
      const actual = result.quality && options.some(option => option.id === result.quality)
        ? result.quality : bitrate === '128' ? 'low' : bitrate === '320' ? 'standard' : 'auto';
      return { url, quality: { actualQuality: actual, options } };
    },
    async resolveLyrics({ track }) {
      const result = await upstream.getLyric(rawTrack(track));
      if (!result?.rawLrc?.trim()) return null;
      return { lyrics: [{ format: 'lrc', content: result.rawLrc }], defaultFormat: 'lrc' };
    },
    resolveCover({ track }) {
      const raw = rawTrack(track);
      return raw.artwork ? { url: mediaUrl(raw.artwork) } : null;
    },
  };
}
