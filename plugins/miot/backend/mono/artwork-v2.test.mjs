import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMiotArtwork } from './artwork-v2.mjs';
import { createMiotCatalog } from './catalog-v2.mjs';
import { Library } from './library.mjs';

test('song lists carry original cover addresses through catalog and library mapping', async () => {
  for (const artwork of ['http://mono-image.localhost/cover-thumbnails/cover.jpg', 'https://images.example/cover.jpg', null]) {
    const api = { list: async () => [{ id: 7, title: 'Song', artwork, associatedArtwork: 'https://images.example/association.jpg', artist: [] }],
      favorites: async () => ({ items: [] }), playlists: async () => [] };
    const catalog = createMiotCatalog({ $mount: async () => api });
    const library = new Library(catalog, { get: async () => null, set: async () => {} });
    const [song] = await library.songs();
    assert.equal(song.cover_url, artwork || '');
    assert.ok(!song.cover_url.includes('/api/v1/songs/'));
  }
});

test('artwork is used directly even when associatedArtwork exists', async () => {
  const remote = { $mount() { throw Error('Remote cover must not be converted'); } };
  for (const track of [{ artwork: 'https://images.example/cover.jpg' },
    { artwork: 'https://images.example/cover.jpg', associatedArtwork: 'https://images.example/associated.png' }]) {
    const artwork = createMiotArtwork(remote, { readMediaTrack: async () => track });
    const image = await artwork.get(1);
    assert.equal(image.url, track.artwork);
    await image.close();await artwork.close();
  }
});

test('local cover keeps its resource open until the image response is complete', async () => {
  const closed = [], requests = [];
  const api = {
    open: async input => { requests.push(input);return { id: 'resource', url: 'http://127.0.0.1:1234/resource' }; },
    close: async input => closed.push(input), $close: async () => {},
  };
  const artwork = createMiotArtwork({ $mount: async () => api }, {
    readMediaTrack: async () => ({ id: 7, artwork: 'http://mono-image.localhost/cover-originals/cover.jpg' }),
  });
  const image = await artwork.get(7);
  assert.equal(image.url, 'http://127.0.0.1:1234/resource');assert.deepEqual(closed, []);
  assert.equal(requests[0].trackId, 7);
  assert.equal(requests[0].original, true);
  await image.close();await image.close();assert.deepEqual(closed, [{ id: 'resource' }]);
  await artwork.close();
});
