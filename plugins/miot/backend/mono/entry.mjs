import { createMiotPlugin } from './node-plugin.mjs';

export default createMiotPlugin(async (ctx, catalog) => {
  let localLyrics;
  ctx.effect(() => async () => { await (await localLyrics)?.$close(); });
  return {
  library: {
    async removeTrack() { throw new Error('当前 Mono 接口不提供删除曲库歌曲'); },
  },
  lyrics: {
    async get(id) {
      const track = await catalog.readMediaTrack(id);
      if (track.associatedLyrics?.lyrics?.length) return track.associatedLyrics;
      if (track.lyrics?.lyrics?.length) return track.lyrics;
      if (track.path && !track.sourceProviderId) {
        const api = await (localLyrics ??= ctx.remote.$mount({
          namespace: 'mono.local-lyrics-host-service', methods: ['resolve'],
        }).catch(error => { localLyrics = undefined; throw error; }));
        return await api.resolve({
          track: { path: track.path, title: track.title, artist: track.artist ?? null },
        }) ?? { lyrics: [] };
      }
      return { lyrics: [] };
    },
  },
  history: {
    // Speaker history stays separate from the Mono player's history.
    async recordPlayed() {},
  },
  };
});
