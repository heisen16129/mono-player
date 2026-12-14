import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./version.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { marketAction } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('market distinguishes uninstalled, installed, and strictly newer releases', () => {
  assert.equal(marketAction('3.0.29'), 'download');
  assert.equal(marketAction('3.0.29', '3.0.29'), 'installed');
  assert.equal(marketAction('1.0.5', '1.0.4'), 'download-update');
  assert.equal(marketAction('1.0.4', '1.0.5'), 'installed');
  assert.equal(marketAction('2.0.10', '2.0.9'), 'download-update');
});

test('market uses semantic versions and does not offer an uncertain downgrade', () => {
  assert.equal(marketAction('1.0.0-preview.12', '1.0.0-preview.9'), 'download-update');
  assert.equal(marketAction('1.0.0', '1.0.0-rc.1'), 'download-update');
  assert.equal(marketAction('1.0.0-rc.2', '1.0.0'), 'installed');
  assert.equal(marketAction('1.0.0+build.2', '1.0.0+build.1'), 'installed');
  assert.equal(marketAction('1.0.0', 'custom'), 'installed');
});
