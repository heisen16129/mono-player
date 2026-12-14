import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./configFields.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { pluginManagerFields } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
test('only explicit false hides a field in plugin management', () => {
  const fields = {
    preset: { default: '{}', showInPluginManager: false },
    apiKey: { default: '' },
    quality: { default: 'lossless', showInPluginManager: true },
  };
  assert.deepEqual(Object.keys(pluginManagerFields({ fields })), ['apiKey', 'quality']);
  assert.deepEqual(Object.keys(fields), ['preset', 'apiKey', 'quality']);
  assert.deepEqual(pluginManagerFields({ fields: { preset: fields.preset } }), {});
  assert.deepEqual(pluginManagerFields(undefined), {});
});
