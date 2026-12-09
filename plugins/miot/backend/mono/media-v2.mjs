import { isAbsolute } from 'node:path';

function networkUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('音源返回了不支持的播放地址');
  }
  return url.href;
}

export function connectMiotMedia(remote, catalog) {
  let mounted;
  const sources = catalog.sourceApi ?? (() => mounted ??= remote.$mount({
    namespace: 'mono.music-source-host-service', methods: ['qualities', 'resolveMusic'],
  }).catch(error => { mounted = undefined; throw error; }));

  return {
    async prepare(id) {
      const track = await catalog.readMediaTrack(id);
      if (!track.sourceProviderId) {
        if (!isAbsolute(track.path)) throw new Error('曲库歌曲没有可用的本地文件');
        return { url: track.path };
      }

      const api = await sources();
      const source = { sourceId: track.sourceProviderId, trackId: track.sourceId };
      if (!source.trackId) throw new Error('歌曲缺少音源 ID');
      const { qualities, defaultQuality } = await api.qualities(source);
      const available = qualities.filter(quality => quality.available);
      const qualityId = available.find(quality => quality.id === defaultQuality)?.id ?? available[0]?.id;
      if (!qualityId) throw new Error('音源没有可播放的音质');
      const detail = track.sourceRaw?.detail;
      const resolved = await api.resolveMusic({
        ...source, qualityId, ...(detail ? { detail } : {}),
      });
      return { url: networkUrl(resolved.url) };
    },
    async close() {
      const service = await mounted;
      await service?.$close();
    },
  };
}
