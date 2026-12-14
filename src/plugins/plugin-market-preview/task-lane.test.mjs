import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./task-lane.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { createMarketLane } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('the market starts three downloads together and advances the next after success or error', async () => {
  const run = createMarketLane(3);
  const started = [];
  const triggers = [];
  const jobs = Array.from({length: 4}, (_, index) => run(() => new Promise((resolve, reject) => {
    started.push(index);
    triggers[index] = index === 0 ? () => reject(new Error('no connection')) : resolve;
  })));
  assert.deepEqual(started, [0, 1, 2]);
  triggers[0]();
  await assert.rejects(jobs[0], /no connection/);
  assert.deepEqual(started, [0, 1, 2, 3]);
  triggers[1](); triggers[2](); triggers[3]();
  await Promise.all(jobs.slice(1));
});

test('installation lane waits for the current install before it starts the next', async () => {
  const run = createMarketLane(1);
  const recorded = [];
  let finish;
  const a = run(async () => { recorded.push(1); await new Promise(resolve => { finish = resolve; }); });
  const b = run(async () => { recorded.push(2); });
  assert.deepEqual(recorded, [1]);
  finish();
  await Promise.all([a, b]);
  assert.deepEqual(recorded, [1, 2]);
});
