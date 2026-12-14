import test from 'node:test';
import assert from 'node:assert/strict';
import { readNewTrackLyrics, stageFallbackTitle, trackLyricsInput } from './trackLyrics.mjs';

const timed = { format: 'qrc', content: 'original words' };
const lrc = { format: 'lrc', content: 'fallback line' };
const parsed = [{ time: 0, text: 'parsed' }];

test('advanced with raw lyrics calls the parser directly and skips lookup', async () => {
  const track = { associatedLyrics: { defaultFormat: 'qrc', lyrics: [lrc, timed] }, lyrics: { lyrics: [lrc] } };
  const lines = await readNewTrackLyrics(track, () => assert.fail('must not look up existing lyrics'), async input => {
    assert.deepEqual(input, timed);
    return { lines: parsed };
  }, () => true);
  assert.deepEqual(lines, parsed);
});

test('missing lyrics invokes lookup immediately, then parses the response', async () => {
  const calls = [];
  const result = readNewTrackLyrics({ lyrics: { lyrics: [] } }, async () => {
    calls.push('lookup');
    return lrc;
  }, async input => {
    calls.push('parse');
    assert.deepEqual(input, lrc);
    return { lines: parsed };
  }, () => true);
  assert.deepEqual(calls, ['lookup']);
  assert.deepEqual(await result, parsed);
  assert.deepEqual(calls, ['lookup', 'parse']);
});

test('stale lookup and parse results cannot be applied to the next track', async () => {
  let current = true;
  const first = await readNewTrackLyrics({}, async () => { current = false; return lrc; },
    () => assert.fail('do not parse superseded lookup'), () => current);
  assert.equal(first, undefined);
  current = true;
  const next = await readNewTrackLyrics({ lyrics: { lyrics: [lrc] } }, () => assert.fail(), async () => {
    current = false;
    return { lines: parsed };
  }, () => current);
  assert.equal(next, undefined);
});

test('an empty associated override falls back to usable lyrics', () => {
  assert.deepEqual(trackLyricsInput({ associatedLyrics: { lyrics: [] }, lyrics: { lyrics: [lrc] } }), lrc);
});

test('stage title waits for a definitive result and never carries over to the next track', async () => {
  let finishLookup;
  const result = readNewTrackLyrics({}, () => new Promise(resolve => { finishLookup = resolve; }),
    () => assert.fail('nothing to parse'), () => true);
  const snapshot = { source: 'new', title: 'New title', lines: [] };
  assert.equal(stageFallbackTitle(snapshot, undefined), '');
  assert.equal(stageFallbackTitle(snapshot, 'old'), '');
  finishLookup(null);
  assert.deepEqual(await result, []);
  assert.equal(stageFallbackTitle(snapshot, 'new'), 'New title');
  assert.equal(stageFallbackTitle({ ...snapshot, lines: parsed }, 'new'), '');
});

test('unavailable lookup or parse is not confirmation of missing lyrics', async () => {
  assert.equal(await readNewTrackLyrics({}, async () => undefined, () => assert.fail(), () => true), undefined);
  assert.equal(await readNewTrackLyrics({ lyrics: { lyrics: [lrc] } },
    () => assert.fail(), async () => null, () => true), undefined);
});
