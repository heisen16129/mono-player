import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('./externalBackgroundMetadata.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { externalLyricsBackgrounds, numericBackgroundOptions } = await import('data:text/javascript,' + encodeURIComponent(js));

function installed(id, overrides = {}, modules = [{ runtime: 'isolated-web', lyricsBackground: true }]) {
  return { manifest: { id, dataVersion: 1, modules }, desired: 'enabled', trust: 'untrusted',
    revision: 'revision-a', grants: ['playback.read', 'files.read'], dataVersion: 1, ...overrides };
}
test('registers only enabled and authorized background pages', () => {
  const active = installed('org.example.mesh');
  const withService = installed('org.example.second', {}, [{ runtime: 'node' }, { runtime: 'isolated-web', lyricsBackground: true }]);
  const map = externalLyricsBackgrounds([
    active, withService,
    installed('org.example.disabled', { desired: 'disabled' }),
    installed('org.example.builtin', { trust: 'builtin' }),
    installed('org.example.denied', { grants: ['files.read'] }),
    installed('org.example.old', { dataVersion: 0 }),
    installed('org.example.renderer', {}, [{ runtime: 'isolated-web', lyricsRenderer: true }]),
    installed('org.example.multiple', {}, [{ runtime: 'isolated-web', lyricsBackground: true }, { runtime: 'isolated-web' }]),
  ]);
  assert.deepEqual([...map.values()], [active, withService]);
});
test('uses fractional steps and excludes nonnumeric fields', () => {
  const options = numericBackgroundOptions({ fields: {
    speed: { type: 'number', title: 'Speed', minimum: 0, maximum: 2, default: .2 },
    secret: { type: 'string', title: 'Token', default: '', secret: true },
  } });
  assert.deepEqual(Object.keys(options), ['speed']);
  assert.deepEqual(options.speed, { label: 'Speed', min: 0, max: 2, default: .2, step: .01 });
  assert.equal(numericBackgroundOptions(), undefined);
});
