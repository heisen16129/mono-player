import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./activation.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { bindMarketActivation } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('market can detach, persist the choice, and reattach from its installed card', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  let tabs = 0;
  const connect = () => { tabs++; return () => { tabs--; }; };
  const first = bindMarketActivation(storage, connect);
  assert.equal(tabs, 1);
  first.setEnabled(false);
  assert.equal(tabs, 0);
  first.dispose();
  const next = bindMarketActivation(storage, connect);
  assert.equal(next.enabled(), false);
  next.setEnabled(true);
  next.setEnabled(true);
  assert.equal(tabs, 1);
  next.dispose();
  assert.equal(tabs, 0);
});

test('a failed preference write does not change the effective marketplace state', () => {
  let tabs = 0;
  const connect = () => { tabs++; return () => { tabs--; }; };
  for (const saved of ['false', 'true']) {
    const enabled = saved === 'true';
    const control = bindMarketActivation({ getItem: () => saved, setItem: () => { throw new Error('denied'); } }, connect);
    assert.throws(() => control.setEnabled(!enabled), /denied/);
    assert.equal(control.enabled(), enabled);
    assert.equal(tabs, Number(enabled));
    control.dispose();
  }
});
