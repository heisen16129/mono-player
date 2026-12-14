import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('./playbackTimeline.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { positionAt, readTrackLyrics, sameSource } = await import('data:text/javascript,' + encodeURIComponent(js));

test('local clock continues at the playback rate, stops while paused, and handles seek anchors', () => {
  assert.equal(positionAt({position: 10, sampledAt: 1000, playing: true, speed: 1.5}, 3000, 30), 13);
  assert.equal(positionAt({position: 14, sampledAt: 3000, playing: false, speed: 1.5}, 5000, 30), 14);
  assert.equal(positionAt({position: 25, sampledAt: 5000, playing: true, speed: 2}, 9000, 30), 30);
  assert.equal(positionAt({position: 2, sampledAt: 5000, playing: true, speed: 1}, 5200, 30), 2.2);
});
test('advanced with embedded lyrics skips lookup', async () => {
  const lines = [{ text: 'current', time: 1 }];
  const track = { lyrics: { defaultFormat: 'enhanced', lyrics: [{ format: 'lrc', content: 'first' }, { format: 'enhanced', content: 'timed' }] } };
  assert.deepEqual(await readTrackLyrics(track, () => assert.fail('lookup was not necessary'), input => {
    assert.deepEqual(input, { format: 'enhanced', content: 'timed' });
    return Promise.resolve({ timeUnit: 'seconds', lines });
  }, () => true), lines);
});
test('looks up missing lyrics and never applies an outdated async result', async () => {
  let active = true;
  let requested = 0;
  const result = await readTrackLyrics({}, async () => {
    requested++;
    return { format: 'lrc', content: 'old' };
  }, async () => {
    active = false;
    return { timeUnit: 'seconds', lines: [{ text: 'old', time: 1 }] };
  }, () => active);
  assert.equal(requested, 1);
  assert.equal(result, undefined);
});
test('matches equivalent Windows sources without merging distinct remote IDs', () => {
  assert.equal(sameSource('D:\\Music\\A.mp3', 'd:/music/a.mp3'), true);
  assert.equal(sameSource('plugin://provider/A', 'plugin://provider/a'), false);
});
