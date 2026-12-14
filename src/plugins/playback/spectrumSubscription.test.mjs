import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./spectrumSubscription.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { createSpectrumSubscription } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('passes bandCount to the host and releases the subscription', async () => {
  let emit, closes = 0;
  const subscribe = createSpectrumSubscription({ async $subscribe(topic, listener, options) {
    assert.equal(topic, 'spectrum');
    assert.deepEqual(options, { bandCount: 96 });
    emit = listener;
    return { close: async () => closes++, done: Promise.resolve() };
  } });
  const frames = [];
  const stop = subscribe({ bandCount: 96 }, (bands, onset) => frames.push({ bands, onset }));
  await Promise.resolve();
  const bands = Array.from({ length: 96 }, (_, i) => ({ lowHz: i, highHz: i + 1, level: 0.5 }));
  const onset = { id: 42, positionSeconds: 18.36, strength: 0.82 };
  emit({ bands, onset });
  stop();
  emit({ bands: [] });
  assert.deepEqual(frames, [{ bands, onset }]);
  assert.equal(closes, 1);
});

test('closing before the host subscription resolves releases the late handle', async () => {
  let resolve, closes = 0;
  const subscribe = createSpectrumSubscription({ $subscribe: () => new Promise(done => { resolve = done; }) });
  subscribe({ bandCount: 5 }, () => assert.fail('closed listener called'))();
  resolve({ close: async () => closes++, done: Promise.resolve() });
  await Promise.resolve();
  assert.equal(closes, 1);
  assert.throws(() => subscribe({ bandCount: 129 }, () => {}), RangeError);
});
