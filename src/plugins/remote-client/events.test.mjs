import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./events.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source.replace(/^import .*$/gm, ''), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const id = '08c53766-780e-4876-a02d-ab3bccb710a3';
const moduleText = `const createRemoteId = () => '${id}'; const HostCallError = Error;\n${outputText}`;
const { createRemoteEvents } = await import(`data:text/javascript;base64,${Buffer.from(moduleText).toString('base64')}`);

for (const deferActivation of [false, true]) {
  test(deferActivation ? 'deferred subscription activates explicitly' : 'default subscription receives an early event', async () => {
    const calls = [];
    const received = [];
    let receiver, delivery;
    const emit = () => receiver({ subscriptionId: id, type: 'mono.remote.event', sequence: 1, data: 'update' });
    const client = {
      async receiveRemoteEvents(listener) {
        receiver = listener;
        return () => {};
      },
      async request(method, params) {
        calls.push(method);
        assert.equal(params.subscriptionId, id);
        if (method === 'services.events.subscribe') {
          assert.equal(params.deferActivation, deferActivation);
          if (!deferActivation) delivery = emit();
          return { subscriptionId: id, requiresAck: true };
        }
        if (method === 'services.events.activate') delivery = emit();
      },
    };
    const subscription = await createRemoteEvents(client, 'handle', new Set(['queue']), () => true)
      .subscribe('queue', data => received.push(data), { deferActivation });
    if (deferActivation) {
      assert.deepEqual(received, []);
      await subscription.activate();
    }
    await delivery;
    assert.deepEqual(received, ['update']);
    assert.deepEqual(calls, [
      'services.events.subscribe',
      ...(deferActivation ? ['services.events.activate'] : []),
      'services.events.ack',
    ]);
    await subscription.close();
    await subscription.done;
  });
}

test('spectrum band count reaches the native event subscription request', async () => {
  const client = {
    async receiveRemoteEvents() { return () => {}; },
    async request(method, params) {
      if (method === 'services.events.subscribe') {
        assert.equal(params.topic, 'spectrum');
        assert.equal(params.bandCount, 96);
        return { subscriptionId: id, requiresAck: false };
      }
    },
  };
  const subscription = await createRemoteEvents(client, 'handle', new Set(['spectrum']), () => true)
    .subscribe('spectrum', () => {}, { bandCount: 96 });
  await subscription.close();
});
