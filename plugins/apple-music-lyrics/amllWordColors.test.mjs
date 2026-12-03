import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { patchWordColors } from './amllWordColors.mjs';

const source = await readFile(new URL('./node_modules/@applemusic-like-lyrics/core/dist/amll-core.mjs', import.meta.url), 'utf8');
const patched = patchWordColors(source);
test('interlude animation stays unchanged and word painting belongs only to lyric lines', () => {
  const originalLineClass = source.indexOf('var LyricLineEl = class');
  const patchedLineClass = patched.indexOf('var LyricLineEl = class');
  assert.ok(originalLineClass > 0 && patchedLineClass > 0);
  assert.ok(!patched.slice(0, patchedLineClass).includes('for (const word of this.splittedWords) {\n      const progress'));
  assert.ok(patched.indexOf('const time = this.lyricPlayer.getCurrentTime();', patchedLineClass) > patchedLineClass);
});
test('word rendering retains native masks and never makes glyphs transparent', () => {
  assert.ok(patched.includes('wordEl.style.maskImage = maskImage;'));
  assert.ok(patched.includes('maskPosition: value'));
  assert.ok(!patched.includes("wordEl.style.color = 'transparent'"));
  assert.ok(!patched.includes('backgroundClip'));
});

test('played, singing, and upcoming words retain all text and use their own colors', () => {
  const start = patched.indexOf('    const time = this.lyricPlayer.getCurrentTime();');
  const end = patched.indexOf('    if (!this.lyricPlayer.getEnableSpring()) return;', start);
  assert.ok(start >= 0 && end > start);
  const paint = new Function('lyric_player_module_default', `return function(){${patched.slice(start, end)}}`)({ active: 'active' });
  const words = ['听见耳畔的呢喃', '别害怕风云', '回头不曾走远'].map((text, index) => ({
    startTime: index * 1000, endTime: (index + 1) * 1000,
    mainElement: { textContent: text, style: { maskImage: 'native-mask' } },
  }));
  const line = { lyricPlayer: { getCurrentTime: () => 1500 }, element: { classList: { contains: () => true } },
    lyricLine: { words }, splittedWords: words };
  paint.call(line);
  assert.equal(words[0].mainElement.style.color, 'var(--highlight, white)');
  assert.match(words[1].mainElement.style.color, /50%/);
  assert.equal(words[2].mainElement.style.color, 'var(--mono-word-dark)');
  assert.deepEqual(words.map(word => word.mainElement.textContent), ['听见耳畔的呢喃', '别害怕风云', '回头不曾走远']);
  assert.ok(words.every(word => word.mainElement.style.maskImage === 'native-mask'));
});
