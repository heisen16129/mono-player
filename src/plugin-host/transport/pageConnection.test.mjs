import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const cwd = fileURLToPath(new URL('../../../', import.meta.url));
const result = await build({
  stdin: {contents: "export { connectPage } from './src/plugin-host/transport/pageConnection'; export { createPageClient } from './src/plugins/connection/client';", resolveDir: cwd},
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { connectPage, createPageClient } =
  await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));

function fixture(t, dispatch, flags = {}) {
  let peer, closes = 0;
  const url = 'https://mono.test/plugin.html';
  const frame = Object.assign(new EventTarget(), {
    src: url, ownerDocument: {baseURI: url},
    hasAttribute: name => name === 'sandbox',
    sandbox: { contains: value => value === 'allow-scripts' },
    contentWindow: { postMessage(_hello, _origin, ports) { [peer] = ports; } },
  });
  const dispose = connectPage(frame, url, {
    ...flags, isCurrent: () => true, dispatch,
    async close() { closes++; },
  });
  t.after(() => { dispose(); peer.close(); });
  return { peer, get closes() { return closes; } };
}
const request = (id, method = 'test.echo', params = null) =>
  ({ apiVersion: 2, requestId: id, method, params });

function wire(peer) {
  const responses = new Map(), waiting = new Map();
  peer.onmessage = ({data}) => {
    if (data.requestId) {
      const done = waiting.get(data.requestId);
      if (done) { waiting.delete(data.requestId); done(data); }
      else responses.set(data.requestId, data);
    }
  };
  return {
    send: value => peer.postMessage(value),
    wait(id) {
      if (responses.has(id)) {
        const result = responses.get(id);
        responses.delete(id);
        return Promise.resolve(result);
      }
      return new Promise(resolve => waiting.set(id, resolve));
    },
  };
}

for (const [name, flags, method] of [
  ['homepage', {nativeAnchorUpdates: true}, 'services.call'],
  ['lyrics', {lyricsSnapshots: true}, 'lyrics.snapshot'],
  ['settings', {}, 'config.get'],
]) {
  test(name + ' connection accepts 10,000 consecutive requests without closing', { timeout: 20000 }, async t => {
    let count = 0;
    const state = fixture(t, async req => { count++; return req.params; }, flags);
    const client = createPageClient(state.peer);
    t.after(() => client.close());
    for (let i = 0; i < 10000; i++) assert.equal(await client.request(method, i), i);
    assert.equal(count, 10000);
    assert.equal(state.closes, 0);
  });
}

test('old SDK IDs keep replay protection; arbitrary legacy IDs do not close the connection', { timeout: 20000 }, async t => {
  const received = [];
  const state = fixture(t, async req => { received.push(req.requestId); });
  const port = wire(state.peer);
  port.send(request('page-1'));
  await port.wait('page-1');
  for (let i = 0; i < 4200; i++) {
    const id = 'legacy-' + i;
    port.send(request(id));
    assert.equal((await port.wait(id)).code, 1);
  }
  port.send(request('page-1'));
  port.send(request('legacy-4199'));
  port.send(request('page-2'));
  await port.wait('page-2');
  assert.equal(received.filter(id => id === 'page-1').length, 1);
  assert.equal(received.filter(id => id === 'legacy-4199').length, 1);
  assert.equal(state.closes, 0);
});

test('host dispatches 20 concurrent requests, rejects only the excess request and resumes', { timeout: 5000 }, async t => {
  const pending = new Map();
  const state = fixture(t, req => req.method !== 'test.hold' ? Promise.resolve('ready') :
    new Promise(resolve => pending.set(req.requestId, resolve)));
  const port = wire(state.peer);
  for (let i = 1; i <= 21; i++) port.send(request('page-' + i, 'test.hold'));
  const overflow = await port.wait('page-21');
  assert.notEqual(overflow.code, 1);
  assert.equal(overflow.message, 'Too many pending requests');
  assert.equal(pending.size, 20);
  for (const [id, complete] of pending) {
    complete(id);
    assert.equal((await port.wait(id)).data, id);
  }
  port.send(request('page-22'));
  assert.equal((await port.wait('page-22')).data, 'ready');
  assert.equal(state.closes, 0);
});

test('shared SDK admits 20 requests and assigns IDs in wire order even with toJSON', { timeout: 5000 }, async t => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const seen = [];
  const state = fixture(t, async req => { seen.push(req.requestId); await hold; return req.params; });
  const client = createPageClient(state.peer);
  let nested;
  const outer = client.request('test.echo', {toJSON() {
    nested = client.request('test.echo', 'nested');
    return 'outer';
  }});
  const rest = Array.from({length: 18}, (_, i) => client.request('test.echo', i));
  await assert.rejects(client.request('test.echo', null), {code: 'CONFLICT'});
  release();
  assert.deepEqual(await Promise.all([nested, outer]), ['nested', 'outer']);
  await Promise.all(rest);
  assert.deepEqual(seen, Array.from({length: 20}, (_,i) => 'page-' + (i+1)));
});
