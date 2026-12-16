import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./windowSettings.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { bindWindowSettings } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('the active shell accepts a visibility flag and opens only native settings', async () => {
  let active = true, available = true, opened = 0;
  const entries = [];
  const send = bindWindowSettings(() => available, () => opened++, v => entries.push(v))(
    async request => request.method, () => active);
  const entry = params => send({ method: 'page.settings.entry', params });
  const open = (params = {}) => send({ method: 'page.settings.open', params });
  assert.equal(await send({ method: 'other', params: {} }), 'other');
  await assert.rejects(entry({ visible: true, x: 20 }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(entry({ visible: 'true' }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(open({ page: 'another.page' }), { code: 'INVALID_ARGUMENT' });
  assert.equal(await entry({ visible: true }), true);
  assert.equal(await open(), null);
  assert.equal(await entry({ visible: false }), true);
  available = false;
  assert.equal(await entry({ visible: true }), false);
  await assert.rejects(open(), { code: 'NOT_FOUND' });
  active = false;
  await assert.rejects(open(), { code: 'PLUGIN_DISABLED' });
  await assert.rejects(entry({ visible: false }), { code: 'PLUGIN_DISABLED' });
  assert.deepEqual(entries, [true, false, false]);
  assert.equal(opened, 1);
});
