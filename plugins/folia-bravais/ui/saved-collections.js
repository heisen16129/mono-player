// Local projection of Folia Bravais' playlist source and its "My Likes" shortcut.
// Mono is the only source of playlist titles, order, covers and track metadata.
import { trackCard } from './model.js';
const playlistPages = new Set(['playlists','playlist']);
export const isPlaylistPage = kind => playlistPages.has(kind);
export const isSavedPage = kind => isPlaylistPage(kind) || kind === 'favorites';
export function favoritesCard(snapshot) {
  const items = Array.isArray(snapshot?.items) ? snapshot.items : [];
  const art = items.map(item => item.track).find(track => track?.associatedArtwork || track?.artwork);
  return { kind:'favorites', title:'我喜欢', subtitle:'我喜欢的音乐',
    artwork:art?.associatedArtwork || art?.artwork, artId:art?.id, coverVersion:art?.coverVersion };
}

const playlistTracks = item => Array.isArray(item?.tracks) ? item.tracks : [];
export function playlistCards(items, favorites) {
  return [favoritesCard(favorites), ...(Array.isArray(items) ? items : []).map(playlist => {
    const tracks = playlistTracks(playlist);
    const art = tracks.find(track => track.associatedArtwork || track.artwork);
    const cover = typeof playlist.cover === 'string' && playlist.cover.trim() ? playlist.cover : null;
    return {
      kind:'playlist', key:playlist.id, title:playlist.name, subtitle:'Mono 歌单',
      count:playlist.statistics?.count ?? tracks.length,
      artwork:cover || art?.associatedArtwork || art?.artwork,
      artId:cover ? undefined : art?.id, coverVersion:cover ? undefined : art?.coverVersion,
    };
  })];
}
export const tracksForPlaylist = (items, id) => playlistTracks(items.find(item => item.id === id)).map(trackCard);
export const tracksForFavorites = snapshot => (Array.isArray(snapshot?.items) ? snapshot.items : [])
  .map(item => item.track).filter(Boolean).map(trackCard);

// Resolve lazily, keep one subscription while either playlist view is on screen, release on exit.
export function createPlaylistSource(resolve, changed) {
  let active;
  function leave() {
    const current = active;
    active = undefined;
    if (current?.link) void current.link.close().catch(() => {});
    if (current?.handle) void current.handle.close().catch(() => {});
  }
  async function load(options) {
    if (!active) {
      const state = { generation:0 };
      active = state;
      state.ready = Promise.resolve().then(resolve).then(handle => {
        if (active !== state) {
          void handle.close().catch(() => {});
          throw new DOMException('Playlist view has closed', 'AbortError');
        }
        state.handle = handle;
        if (Object.hasOwn(handle.descriptor.events ?? {}, 'playlistsChanged')) {
          void handle.subscribe('playlistsChanged', () => {
            if (active !== state) return;
            state.generation++;
            state.items = undefined;
            changed();
          }).then(link => {
            if (active === state) state.link = link;
            else void link.close().catch(() => {});
          }).catch(() => {});
        }
        return handle;
      }).catch(error => {
        if (active === state) active = undefined;
        throw error;
      });
    }
    const state = active, handle = await state.ready;
    if (options?.signal?.aborted || active !== state) throw new DOMException('Playlist view has closed', 'AbortError');
    if (state.items) return state.items;
    const generation = state.generation;
    const items = await handle.call('playlists', {}, options);
    if (options?.signal?.aborted || active !== state) throw new DOMException('Playlist view has closed', 'AbortError');
    const result = Array.isArray(items) ? items : [];
    if (generation === state.generation) state.items = result;
    return result;
  }
  return { load, leave };
}
