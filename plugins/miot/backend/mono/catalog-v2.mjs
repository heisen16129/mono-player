const libraryService = 'mono.library-host-service';
const favoriteService = 'mono.favorite-host-service';
const playlistService = 'mono.playlist-host-service';
const sourcesService = 'mono.music-source-host-service';

async function timedRead(stage, read) {
  const start = performance.now();
  console.info(`[miot-catalog] ${stage} started`);
  let outcome = 'failed';
  try {
    const result = await read();
    outcome = 'completed';
    return result;
  } finally {
    console.info(`[miot-catalog] ${stage} ${outcome} elapsed_ms=${Math.round(performance.now() - start)}`);
  }
}

function asMiotTrack(track) {
  return {
    id: String(track.id),
    title: track.title,
    artists: track.artist ?? [],
    album: track.album,
    duration: track.duration,
    addedAt: track.addedAt,
    artwork: track.artwork ?? null,
    source: track.sourceProviderId
      ? { kind: 'remote', providerId: track.sourceProviderId, sourceId: track.sourceId }
      : { kind: 'local' },
  };
}

function page(items, { cursor, limit = 200 }) {
  const offset = cursor ?? 0;
  const next = offset + limit;
  return { items: items.slice(offset, next), nextCursor: next < items.length ? next : undefined };
}

export function createMiotCatalog(remote) {
  let libraryMount;
  let favoriteMount;
  let playlistMount;
  let sourcesMount;
  let snapshot;
  const searchResults = new Map();
  const imported = new Map();
  let expires = 0;
  const library = () => libraryMount ??= remote.$mount({
    namespace: libraryService,
    methods: ['list'],
  }).catch(error => { libraryMount = undefined; throw error; });
  const favoriteApi = () => favoriteMount ??= remote.$mount({
    namespace: favoriteService,
    methods: ['favorites', 'addFavorite', 'removeFavorite'],
  }).catch(error => { favoriteMount = undefined; throw error; });
  const playlistApi = () => playlistMount ??= remote.$mount({
    namespace: playlistService,
    methods: ['playlists', 'editPlaylistTracks'],
  }).catch(error => { playlistMount = undefined; throw error; });
  const sources = () => sourcesMount ??= remote.$mount({
    namespace: sourcesService,
    methods: ['listSources', 'search', 'qualities', 'resolveMusic'],
  }).catch(error => { sourcesMount = undefined; throw error; });

  async function readCatalog() {
    if (snapshot && Date.now() < expires) return snapshot;
    expires = Date.now() + 1000;
    const pending = (async () => {
      const [tracks, favorites, playlists] = await Promise.all([
        timedRead('library.list', async () => (await library()).list({})),
        timedRead('library.favorites', async () => (await favoriteApi()).favorites({})),
        timedRead('library.playlists', async () => (await playlistApi()).playlists({})),
      ]);
      const byId = new Map([...tracks, ...favorites.items.map(item => item.track),
        ...playlists.flatMap(item => item.tracks)].map(track => [String(track.id), track]));
      return { tracks, favorites: favorites.items, playlists, byId };
    })();
    snapshot = pending;
    try { return await pending; } catch (error) {
      if (snapshot === pending) snapshot = undefined;
      throw error;
    }
  }
  async function rawTrack(id) {
    const track = imported.get(String(id)) ?? (await readCatalog()).byId.get(String(id));
    if (!track) throw new Error('歌曲已从 Mono 曲库中移除');
    return track;
  }
  async function editPlaylist(id, ids, add) {
    const tracks = await Promise.all(ids.map(rawTrack));
    const api = await playlistApi();
    const result = await api.editPlaylistTracks({ id, tracks, add });
    snapshot = undefined;
    return result;
  }

  return {
    readMediaTrack: rawTrack,
    sourceApi: sources,
    library: {
      listTracks: async params => page([...(await readCatalog()).tracks, ...imported.values()].map(asMiotTrack), params),
      getTrack: async id => asMiotTrack(await rawTrack(id)),
    },
    favorites: {
      list: async params => page((await readCatalog()).favorites.map(item => asMiotTrack(item.track)), params),
      async set(id, add) {
        const api = await favoriteApi();
        const favorite = (await readCatalog()).favorites.find(item => String(item.track.id) === String(id));
        if (add && !favorite) await api.addFavorite({ track: await rawTrack(id) });
        if (!add && favorite) await api.removeFavorite({ id: favorite.id });
        snapshot = undefined;
      },
    },
    playlists: {
      list: async params => page((await readCatalog()).playlists.map(({ id, name }) => ({ id, name })), params),
      listTracks: async (id, params) => page(
        ((await readCatalog()).playlists.find(item => item.id === id)?.tracks ?? []).map(asMiotTrack), params),
      addTracks: (id, ids) => editPlaylist(id, ids, true),
      removeTracks: (id, ids) => editPlaylist(id, ids, false),
    },
    sources: {
      list: async () => (await sources()).listSources({ capability: 'music' }),
      async search({ query, providerId, limit }) {
        const result = JSON.parse(await (await sources()).search({
          capability: 'music', keyword: query, sourceId: providerId, limit,
        }));
        return { items: result.tracks.map(track => {
          const id = JSON.stringify([track.providerId, track.id]);
          const raw = { ...track, id, sourceProviderId: track.providerId, sourceId: track.id };
          searchResults.set(id, raw);
          if (searchResults.size > 512) searchResults.delete(searchResults.keys().next().value);
          return { ...asMiotTrack(raw), sourceRaw: track.sourceRaw };
        }) };
      },
      importTracks(items) {
        const tracks = items.map(({ providerId, sourceId }) => {
          const track = searchResults.get(JSON.stringify([providerId, sourceId]));
          if (!track) throw new Error('搜索结果已过期，请重新搜索');
          return track;
        });
        for (const track of tracks) imported.set(track.id, track);
        snapshot = undefined;
        return tracks.map(asMiotTrack);
      },
    },
    async dispose() {
      await Promise.allSettled([libraryMount, sourcesMount].map(async mount => (await mount)?.$close()));
    },
  };
}
