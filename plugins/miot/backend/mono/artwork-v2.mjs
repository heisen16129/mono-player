export function createMiotArtwork(remote, catalog) {
  let mount;
  return {
    async get(id) {
      const track = await catalog.readMediaTrack(id);
      const artwork = track.artwork;
      if (!artwork) return null;
      if (/^(?:https?:|data:image\/)/i.test(artwork) && !/^https?:\/\/mono-image\.localhost\//i.test(artwork)) {
        return { url: artwork, async close() {} };
      }
      const api = await (mount ??= remote.$mount({
        namespace: 'mono.artwork-host-service', methods: ['open', 'close'],
      }).catch(error => { mount = undefined; throw error; }));
      const trackId = Number(track.id);
      const resource = await api.open({
        artwork, original: true,
        ...(Number.isSafeInteger(trackId) && trackId > 0 ? { trackId } : {}),
      });
      let closed = false;
      return { url: resource.url, async close() {
        if (closed) return;
        closed = true;
        await api.close({ id: resource.id }).catch(() => {});
      } };
    },
    async close() { await (await mount)?.$close(); },
  };
}
