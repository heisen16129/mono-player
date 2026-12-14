import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./windowBackground.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { windowBackgroundSource } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('the home theme remains selected when opening and closing follow-home lyrics', () => {
  assert.deepEqual([false, true, false].map(open => windowBackgroundSource(open, true, true)), ['theme', 'theme', 'theme']);
});

test('existing lyric backgrounds take over only while visible and configured', () => {
  assert.equal(windowBackgroundSource(false, true, false), 'theme');
  assert.equal(windowBackgroundSource(true, false, false), 'theme');
  assert.equal(windowBackgroundSource(true, true, false), 'lyrics');
});
