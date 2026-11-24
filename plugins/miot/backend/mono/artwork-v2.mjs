const chunkSize = 24 * 1024;
const maxImageSize = 2 * 1024 * 1024;

export function createMiotArtwork(remote, catalog) {
  let mount;
  const cache = new Map();
  async function load(track) {
    const artwork = track.associatedArtwork || track.artwork;
    if (!artwork) return null;
    const api = await (mount ??= remote.$mount({
      namespace: 'mono.artwork-service', methods: ['open', 'close', 'readRemote'],
    }).catch(error => { mount = undefined; throw error; }));
    if (/^https?:/i.test(artwork) && !/^https?:\/\/mono-image\.localhost\//i.test(artwork)) {
      const { url } = await api.readRemote({ url: artwork });
      const match = /^data:(image\/(?:png|jpeg|webp|gif|bmp));base64,(.+)$/.exec(url);
      return match ? { type: match[1], bytes: Buffer.from(match[2], 'base64') } : null;
    }
    const trackId = Number(track.id);
    const resource = await api.open({
      artwork, original: false,
      ...(Number.isSafeInteger(trackId) && trackId > 0 ? { trackId } : {}),
    });
    try {
      const response = await fetch(resource.url, { signal: AbortSignal.timeout(5000) });
      const type = response.headers.get('content-type')?.split(';')[0];
      const size = Number(response.headers.get('content-length'));
      if (!response.ok || !/^image\/(?:png|jpeg|webp|gif|bmp)$/.test(type ?? '') || size <= 0 || size > maxImageSize) {
        await response.body?.cancel();
        return null;
      }
      return { type, bytes: Buffer.from(await response.arrayBuffer()) };
    } finally {
      await api.close({ id: resource.id }).catch(() => {});
    }
  }
  return {
    async chunk(id, offset) {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset % chunkSize !== 0) throw new Error('无效的封面读取位置');
      const track = await catalog.readMediaTrack(id);
      const key = JSON.stringify([id, track.associatedArtwork, track.artwork, track.coverVersion]);
      let pending = cache.get(key);
      if (!pending) {
        pending = load(track).catch(() => { cache.delete(key); return null; });
        cache.set(key, pending);
        if (cache.size > 16) cache.delete(cache.keys().next().value);
      }
      const image = await pending;
      if (!image) return null;
      const end = Math.min(offset + chunkSize, image.bytes.length);
      return { type: image.type, data: image.bytes.subarray(offset, end).toString('base64'),
        next: end < image.bytes.length ? end : null };
    },
    async close() { cache.clear(); await (await mount)?.$close(); },
  };
}
