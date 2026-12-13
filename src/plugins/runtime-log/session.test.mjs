import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./session.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { connectRuntimeLog } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
const snapshot = cursor => ({ enabled: true, epoch: 'session', cursor, reset: cursor === 1, entries: [] });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('subscribe before reading; bursts share a cursor refresh and unsubscribe on close', async () => {
  const calls = [];
  const values = [];
  const late = deferred();
  let event;
  const remote = {
    $subscribe: async (_topic, listener) => {
      calls.push('subscribe');
      event = listener;
      return { done: new Promise(() => {}) };
    },
    snapshot: async params => {
      calls.push(params);
      if (params.after === 1) return late.promise;
      return snapshot((params.after ?? 0) + 1);
    },
  };
  const client = {
    $mount: async () => remote,
    $unmount: async () => { calls.push('unmount'); },
  };
  const session = connectRuntimeLog(client, value => values.push(value.cursor), assert.fail);
  await settle();
  assert.deepEqual(calls, ['subscribe', {}]);
  event(); event(); event();
  await settle();
  assert.deepEqual(calls, ['subscribe', {}, { epoch: 'session', after: 1 }]);
  event(); event();
  late.resolve(snapshot(2));
  await settle();
  assert.deepEqual(values, [1, 2, 3]);
  assert.deepEqual(calls.at(-1), { epoch: 'session', after: 2 });
  session.close();
  event();
  await settle();
  assert.equal(calls.at(-1), 'unmount');
});

test('closing during a snapshot does not publish late data', async () => {
  const pending = deferred();
  let closed = 0;
  const session = connectRuntimeLog({
    $mount: async () => ({
      $subscribe: async () => ({ done: new Promise(() => {}) }),
      snapshot: () => pending.promise,
    }),
    $unmount: async () => { closed++; },
  }, assert.fail, assert.fail);
  await settle();
  session.close();
  pending.resolve(snapshot(1));
  await settle();
  assert.equal(closed, 1);
});
