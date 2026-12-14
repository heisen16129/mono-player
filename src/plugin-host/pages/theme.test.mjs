import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function load(path, map = s => s) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(map(source), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}
const { validatePageTheme } = await load('../../../packages/plugin-contracts/src/page-theme.ts');
const { createPageEvents } = await load('../transport/configEvents.ts',
  s => s.replace(/^import .*$/m, 'const HOST_API_VERSION = 2;'));

test('isolated plugin receives only checked theme colors, never background URLs', () => {
  const colors = {
    '--smw-text-body': '#ffffff', '--smw-bg-panel': '#181c29',
    '--smw-theme-bg-image': 'url(file:///private-wallpaper.png)',
    '--smw-bg-input': 'url(https://example.test/resource)',
  };
  const validColor = value => /^#[a-f0-9]{6}$/i.test(value);
  assert.deepEqual(validatePageTheme({ colorScheme: 'dark', colors }, validColor), {
    colorScheme: 'dark', colors: { '--smw-bg-panel': '#181c29', '--smw-text-body': '#ffffff' },
  });
  assert.equal(validatePageTheme({ colorScheme: 'dark', colors: {} }, validColor), undefined);
  assert.equal(validatePageTheme({ colorScheme: 'url', colors }, validColor), undefined);
});

test('theme subscription delivers initial and changed palette without reconnecting', async () => {
  let seen, changed, disposed = false, palette = { colorScheme: 'light' };
  const events = createPageEvents({
    async dispatch(req) {
      assert.equal(req.method, 'page.theme.snapshot');
      return palette;
    },
    watchTheme(callback) { changed = callback; return () => { disposed = true; }; },
  }, event => { seen = event; }, () => assert.fail('connection closed unexpectedly'));
  assert.deepEqual(await events.dispatch({ method: 'events.subscribe', params: { topic: 'page.theme.changed' } }), palette);
  palette = { colorScheme: 'dark' };
  changed();
  await new Promise(setImmediate);
  assert.equal(seen.topic, 'page.theme.changed');
  assert.deepEqual(seen.data, palette);
  events.stop();
  assert.equal(disposed, true);
});
