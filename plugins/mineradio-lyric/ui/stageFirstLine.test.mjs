import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const adapter = readFileSync(new URL('./adapter.js.part', import.meta.url), 'utf8');
const start = adapter.indexOf('  function showFirstMonoStageLine() {');
const end = adapter.indexOf('  function applyPlayback(payload) {', start);
assert.ok(start >= 0 && end > start);

function fixture(mode = 'cinema') {
  const built = [], order = [];
  const ctx = vm.createContext({
    state: { firstStageLinePending: true }, fx: { particleLyrics: true, lyricDisplayMode: mode },
    audio: {}, playing: true, position: 2, lyricsLines: [{ t: 0 }, { t: 1.9 }, { t: 3 }],
    stageLyrics: { current: null, currentIdx: -1 },
    stageLyricProgressPreviewActive: () => false,
    stageLyricPlaybackSeconds: () => ctx.position,
    getAdjustedLyricPlaybackTime: t => t,
    findStageLyricIndexAtTime: t => ctx.lyricsLines.findLastIndex(line => line.t <= t),
    stageLyricContextEntry: index => ({ text: 'line ' + index, lineIndex: index, role: 'current' }),
    normalizeLyricDisplayMode: mode => mode,
    stageLyricTrackBaseEntry: index => ({ text: 'line ' + index, lineIndex: index, role: 'context' }),
    stageLyricTrackKeyForMode: mode => 'current-track|' + mode,
    showStageLine: payload => {
      order.push('3d'); built.push(payload); ctx.stageLyrics.current = {};
      if (payload.trackEntries.length) order.push('schedule-neighbor-rows');
      return true;
    },
    disposeStageLyricPrewarmMesh: () => order.push('cancel-redundant-prewarm'),
    clearStageLyricWarmup: () => order.push('clear-warmup'),
    markStageLyricsPlaybackResume: reason => order.push(reason),
    scheduleStageLyricSingleLineNextPrewarm: () => order.push('schedule-next-line'),
    tickLyricsParticles: () => order.push('normal-frame'),
  });
  vm.runInContext(adapter.slice(start, end), ctx);
  return { ctx, built, order, tick: () => vm.runInContext('tickLyricsParticles()', ctx) };
}

test('first frame builds one timed 3D row before normal warm-up without switching layout modes', () => {
  const { ctx, built, order, tick } = fixture();
  tick();
  tick();
  assert.equal(built.length, 1, 'only one synchronous bootstrap per song');
  assert.equal(built[0].mode, 'cinema');
  assert.equal(built[0].entries.length, 1);
  assert.equal(built[0].trackEntries.length, 1);
  assert.equal(built[0].entries[0].text, 'line 1', 'use the current timed line, not always line zero');
  assert.equal(ctx.stageLyrics.currentIdx, 1);
  assert.deepEqual(order, ['3d', 'schedule-neighbor-rows', 'cancel-redundant-prewarm', 'clear-warmup', 'playback-started', 'normal-frame', 'normal-frame']);
});

test('pausing and an intro with no due lyric do not render text early', () => {
  const { ctx, built, tick } = fixture('single');
  ctx.playing = false;
  tick();
  ctx.playing = true;
  ctx.lyricsLines = [{ t: 4 }];
  tick();
  assert.equal(built.length, 0);
  ctx.position = 4;
  tick();
  assert.equal(built.length, 1);
  assert.equal(built[0].mode, 'single');
  assert.equal(built[0].trackEntries.length, 0);
});
