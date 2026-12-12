import test from 'node:test';
import assert from 'node:assert/strict';
import { reconnectingService } from './reconnecting-service.mjs';
const stale = () => new Error('Node host services.call: Remote service handle is no longer available');
test('concurrent stale readers share a replacement mount', async () => {
  let mounts = 0, closes = 0;
  const api = reconnectingService({ async $mount() {
    const generation = ++mounts;
    return { read: async () => { if (generation === 1) throw stale(); return 42; }, $close: async () => { closes++; } };
  } }, 'test', ['read'], ['read']);
  assert.deepEqual(await Promise.all([api.read(), api.read()]), [42, 42]);
  assert.equal(mounts, 2); await api.$close(); assert.equal(closes, 2);
  await assert.rejects(api.read(), /closed/);
});
test('writes are never replayed and next explicit request remounts', async () => {
  let mounts = 0, writes = 0;
  const api = reconnectingService({ async $mount() { mounts++; return { write: async () => { writes++; throw stale(); } }; } }, 'test', ['write'], []);
  await assert.rejects(api.write()); assert.equal(writes, 1); assert.equal(mounts, 1);
  await assert.rejects(api.write()); assert.equal(writes, 2); assert.equal(mounts, 2);
});
test('permission failures are not retried and stale failures retry only once', async () => {
  for (const [message, expected] of [['Remote service access is not authorized', 1], ['Node host services.call: Remote service handle is not authorized', 1], ['Remote service handle is no longer available', 2]]) {
    let calls = 0;
    const api = reconnectingService({ async $mount() { return { read: async () => { calls++; throw new Error(message); } }; } }, 'test', ['read'], ['read']);
    await assert.rejects(api.read()); assert.equal(calls, expected);
  }
});
test('failed mount is cleared for page retry', async () => {
  let attempts = 0;
  const api = reconnectingService({ async $mount() { if (++attempts === 1) throw new Error('offline'); return { read: async () => 42 }; } }, 'test', ['read'], ['read']);
  await assert.rejects(api.read()); assert.equal(await api.read(), 42);
});

test('catalog page retry recovers cached host handles after provider restart', async () => {
  const { createMiotCatalog } = await import('./catalog-v2.mjs');
  let revoked = false;
  const counts = new Map();
  const catalog = createMiotCatalog({ async $mount({ namespace }) {
    const count = (counts.get(namespace) ?? 0) + 1; counts.set(namespace, count);
    const read = value => async () => { if (revoked && count === 1) throw stale(); return value; };
    return { list: read([]), favorites: read({ items: [] }), playlists: read([]), $close: async () => {} };
  } });
  await catalog.library.listTracks({});
  // Invalidate the catalog snapshot without waiting for its TTL.
  catalog.sources.importTracks([]); revoked = true;
  assert.deepEqual(await catalog.library.listTracks({}), { items: [], nextCursor: undefined });
  assert.deepEqual([...counts.values()], [2, 2, 2]);
  await catalog.dispose();
});
