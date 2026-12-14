import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./selectLyricsBackground.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { selectLyricsBackground } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('plugin backgrounds take priority over host loading and web content', () => {
  assert.equal(selectLyricsBackground({ plugin: true, useStyledBackground: false, loading: true, liveWeb: true }), 'plugin');
});

test('live wallpaper mounts during loading and falls back when its session fails', () => {
  const options = { plugin: false, useStyledBackground: false };
  assert.equal(selectLyricsBackground({ ...options, loading: true }), 'loading');
  assert.equal(selectLyricsBackground({ ...options, loading: true, liveWeb: true }), 'web-live');
  assert.equal(selectLyricsBackground(options), 'media');
});

test('preview selects a prepared web poster or uses the regular host background', () => {
  const options = { plugin: false, useStyledBackground: false };
  assert.equal(selectLyricsBackground({ ...options, webPoster: true }), 'web-poster');
  assert.equal(selectLyricsBackground(options), 'media');
  assert.equal(selectLyricsBackground({ ...options, useStyledBackground: true }), 'styled');
});
