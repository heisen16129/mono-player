import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createMiotCatalog } from './catalog-v2.mjs';
import { Library } from './library.mjs';

const source = await readFile(new URL('../src/utils/favorites.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const module = { exports: {} };
new Function('module', 'exports', compiled)(module, module.exports);
const { findFavoritesPlaylist } = module.exports;

function fixture(playlistIds = []) {
  const tracks = [7, 8].map(id => ({ id, title: `Song ${id}`, artist: [], path: `C:/music/${id}.mp3` }));
  let favorites = [{ id: 101, track: tracks[1] }];
  const writes = [];
  const values = new Map([['mono_playlist_ids', JSON.stringify(playlistIds)]]);
  const api = {
    list: async () => tracks,
    favorites: async () => ({ items: [...favorites] }),
    playlists: async () => [],
    async addFavorite({ track }) { writes.push(['add', track.id]); favorites.push({ id: 102, track }); },
    async removeFavorite({ id }) { writes.push(['remove', id]); favorites = favorites.filter(item => item.id !== id); },
    async editPlaylistTracks() { assert.fail('Favorite actions must not edit an ordinary playlist'); },
  };
  const services = {
    'mono.library-host-service': ['list'],
    'mono.favorite-host-service': ['favorites', 'addFavorite', 'removeFavorite'],
    'mono.playlist-host-service': ['playlists', 'editPlaylistTracks'],
  };
  const catalog = createMiotCatalog({ async $mount({ namespace, methods }) {
    assert.deepEqual(methods, services[namespace]);
    return Object.fromEntries(methods.map(method => [method, api[method]]));
  } });
  const library = new Library(catalog, { get: async key => values.get(key) ?? null, set: async (key, value) => values.set(key, value) });
  return { library, writes };
}

test('Mono playlist 1 is all songs; favorite status reads the actual favorites playlist', async () => {
  const { library } = fixture();
  const playlists = await library.playlists();
  assert.equal(playlists.find(item => item.id === 1).monoId, '__all');
  const favorites = findFavoritesPlaylist(playlists);
  assert.equal(favorites.monoId, '__favorites');
  const songs = await library.songs();
  const favorited = await library.playlistSongs(favorites.id);
  assert.equal(favorited.some(item => item.id === songs[0].id), false);
  assert.equal(favorited.some(item => item.id === songs[1].id), true);
});

test('persisted playlist ID mappings do not determine the favorites playlist', async () => {
  const { library } = fixture(['retired', '__all', 'custom', '__favorites']);
  const favorites = findFavoritesPlaylist(await library.playlists());
  assert.equal(favorites?.id, 4);
  assert.equal(favorites?.monoId, '__favorites');
});

test('favorite add and remove update Mono favorites, leaving all songs intact', async () => {
  const { library, writes } = fixture();
  const favorites = findFavoritesPlaylist(await library.playlists());
  const songs = await library.songs();
  await library.editPlaylist(favorites.id, [songs[0].id], true);
  assert.equal((await library.playlistSongs(favorites.id)).length, 2);
  await library.editPlaylist(favorites.id, [songs[1].id], false);
  assert.deepEqual((await library.playlistSongs(favorites.id)).map(song => song.id), [songs[0].id]);
  assert.deepEqual(writes, [['add', 7], ['remove', 101]]);
  assert.equal((await library.songs()).length, 2);
});

test('a renamed favorites playlist is identified by its host marker', () => {
  const favorites = { id: 9, type: 'normal', name: 'My saved songs', is_favorite: true };
  assert.equal(findFavoritesPlaylist([{ id: 1, type: 'normal', name: '收藏', is_favorite: false }, favorites]), favorites);
});

test('no favorites marker does not fall back to all songs or an ordinary playlist named 收藏', () => {
  assert.equal(findFavoritesPlaylist([{ id: 1, type: 'normal', name: '全部歌曲', is_favorite: false },
    { id: 2, type: 'normal', name: '收藏', is_favorite: false }]), undefined);
});
