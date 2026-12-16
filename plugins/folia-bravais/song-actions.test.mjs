import test from 'node:test';
import assert from 'node:assert/strict';
import { createSongActions } from './ui/song-actions.js';

class Element {
  constructor(name) { this.name = name; this.dataset = {}; this.attributes = {}; this.children = []; this.hidden = false; this.classes = new Set(); }
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.length; }
  classList = { contains: value => this.classes.has(value), toggle: (value, on) => on ? this.classes.add(value) : this.classes.delete(value) };
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  append(...children) { this.children.push(...children); }
  click() { this.onclick({ stopPropagation() {} }); }
  find(id) { return this.dataset.bravaisAction === id ? this : this.children.map(child => child.find(id)).find(Boolean); }
}
globalThis.document = { createElement: name => new Element(name) };
const rest = () => new Promise(resolve => setImmediate(resolve));
function scene() {
  const calls = [];
  const tile = new Element('tile'), copy = new Element('copy'), subtitle = new Element('small');
  tile.append(copy); copy.append(subtitle);
  const card = { kind: 'track', title: 'Song', raw: { id: 3, path: 'C:\\Music\\Song.mp3', artist: ['Artist'], album: 'Album', duration: 65 } };
  let current = false;
  let playable = false;
  const actions = createSongActions({
    open: page => calls.push(page), playCard: () => calls.push('play'), format: () => '1:05',
    trackPlayback: () => ({ current, playing: current }),
    enterPlayback: () => calls.push('enter'), canEnterPlayback: () => playable,
    changed: () => actions.sync(tile, card, true),
  });
  actions.attach(tile, card, copy, subtitle);
  actions.sync(tile, card, true);
  return { actions, calls, tile, card, setPlayback: value => { current = playable = value; actions.sync(tile, card, true); } };
}

test('song metadata opens the album/artist and shows duration; playback arrow needs current song and native bridge', async () => {
  const { calls, tile, setPlayback } = scene();
  const enter = tile.find('enter');
  assert.equal(enter.hidden, true);
  tile.find('open-artist').click();
  tile.find('open-album').click();
  assert.deepEqual(calls.map(page => [page.kind, page.key]), [['artist', 'Artist'], ['album', 'Album']]);
  assert.ok(tile.children[0].children[1].children.some(child => child.textContent === '1:05'));
  setPlayback(true);
  assert.equal(enter.hidden, false);
  assert.equal(tile.find('play').dataset.action, 'pause');
  enter.click();
  await rest();
  assert.equal(calls.at(-1), 'enter');
});

test('queue derives membership from native paths, appends new tracks and can insert an existing one', async () => {
  const { actions, tile } = scene();
  const selected = tile.find('enqueue');
  assert.equal(selected.hidden, true);
  const commands = [];
  let tracks = [];
  actions.setQueue({
    descriptor: { methods: { readQueue: {}, append: {}, insertNext: {} } },
    async call(method, args) {
      commands.push(method);
      if (args.track) {
        assert.equal(args.track.path, 'C:\\Music\\Song.mp3');
        tracks = [{ path: 'c:/music/song.mp3' }];
      }
      return { tracks };
    }
  });
  await rest();
  assert.equal(selected.hidden, false);
  assert.match(selected.innerHTML, /加入队列/);
  selected.click();
  await rest();
  assert.match(selected.innerHTML, /已在队列/);
  selected.click();
  await rest();
  assert.deepEqual(commands, ['readQueue', 'append', 'insertNext']);
});

test('favorite controls only expose an actual granted method and reflect the existing favorite ID', async () => {
  const { actions, tile } = scene();
  const like = tile.find('favorite');
  assert.equal(like.hidden, true);
  const commands = [];
  let items = [];
  actions.setFavorite({
    descriptor: { methods: { favorites: {}, addFavorite: {}, removeFavorite: {} } },
    async call(method, args) {
      commands.push(method);
      if (method === 'addFavorite') items = [{ id: 8, track: args.track }];
      if (method === 'removeFavorite') { assert.equal(args.id, 8); items = []; }
      return { items };
    },
  });
  await rest();
  like.click();
  await rest();
  assert.equal(like.attributes['aria-pressed'], 'true');
  like.click();
  await rest();
  assert.equal(like.attributes['aria-pressed'], 'false');
  assert.ok(commands.includes('addFavorite'));
  assert.ok(commands.includes('removeFavorite'));
});
