import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
const source = await readFile(new URL('./lyricsFeed.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { createLyricsFeed, activeLineAt, sourceKey } = await import('data:text/javascript,' + encodeURIComponent(outputText));
const topic = 'lyrics.content.changed';
const snapshot = (source, title, extras) => ({ source, title, artist: '', album: '', cover: null,
  duration: 60, currentTime: 0, isPlaying: true, activeLyricIndex: -1, lyricTimeOffset: 0,
  lines: [{text: title, time: 0}], ...extras });
const sample = (currentPath, position, isPlaying = true, speed = 1) => ({ currentPath, position, isPlaying, speed });
const turn = () => new Promise(resolve => setImmediate(resolve));

test('subscription replaces snapshot reads; the clock advances, seeks and pauses locally', async () => {
  let handler, closed = 0, time = 0;
  const reads = [], views = [];
  const feed = createLyricsFeed({
    async request(method) { reads.push(method); },
    async subscribe(name, fn) {
      assert.equal(name, topic); handler = fn;
      return { initial: snapshot('a', 'A'), close: async () => { closed++; } };
    },
  }, value => views.push(value), () => time);
  await feed.start([topic]);
  assert.deepEqual(reads, []);
  feed.onState(sample('a', 0));
  time = 1250;
  assert.equal(feed.position(), 1.25);
  feed.onState(sample('a', 1.25, true, 2));
  time = 2250;
  assert.equal(feed.position(), 3.25);
  feed.onState(sample('a', 19, false, 2));
  time = 2800;
  assert.equal(feed.position(), 19);
  assert.equal(views.at(-1).isPlaying, false);
  handler(snapshot('a', 'A', { currentTime: 3, cover: 'new-cover' }));
  assert.equal(feed.position(), 19, 'content refresh must not reset the playhead');
  assert.equal(views.at(-1).cover, 'new-cover');
  feed.stop();
  handler(snapshot('b', 'Late'));
  assert.equal(views.at(-1).title, 'A');
  assert.equal(closed, 1);
});

test('new playback anchor rejects old lyrics and rapid track changes', async () => {
  let handler;
  const views = [];
  const feed = createLyricsFeed({ subscribe: async (_, cb) => {
    handler = cb; return { initial: snapshot('A', 'A'), close: async () => {} };
  } }, v => views.push(v), () => 0);
  await feed.start([topic]);
  feed.onState(sample('B', 7));
  assert.deepEqual(views.at(-1).lines, []);
  feed.onState(sample('C', 12));
  handler(snapshot('B', 'B'));
  assert.equal(views.at(-1).title, 'A');
  handler(snapshot('C', 'C'));
  assert.equal(views.at(-1).title, 'C');
  assert.equal(feed.position(), 12);
  feed.stop();
});

test('older host reads once on entry and once per track change, never per state sample', async () => {
  const pending = [], views = [];
  const feed = createLyricsFeed({ request: (method, _, options) => {
    assert.equal(method, 'lyrics.snapshot');
    return new Promise(resolve => pending.push({ resolve, signal: options.signal }));
  } }, v => views.push(v), () => 0);
  const starting = feed.start([]);
  pending[0].resolve(snapshot('a', 'A'));
  await starting;
  feed.onState(sample('a', 1));
  feed.onState(sample('a', 2));
  assert.equal(pending.length, 1);
  feed.onState(sample('b', 0));
  feed.onState(sample('b', 1));
  feed.onState(sample('c', 3));
  assert.equal(pending.length, 3);
  pending[2].resolve(snapshot('c', 'C'));
  pending[1].resolve(snapshot('b', 'B'));
  await turn();
  assert.equal(views.at(-1).title, 'C');
  feed.stop();
  assert.ok(pending.every(({signal}) => signal.aborted));
});

test('line selection is local and Windows extended paths match', () => {
  const lines = [3, 6, 6, 9].map(startTime => ({ startTime }));
  assert.equal(activeLineAt(lines, 2), -1);
  assert.equal(activeLineAt(lines, 6), 2);
  assert.equal(activeLineAt(lines, 12), 3);
  assert.equal(sourceKey(String.raw`\\?\D:\Music\A.flac`), 'd:/music/a.flac');
});
