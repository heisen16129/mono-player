import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import test from 'node:test';
import plugin from '../dist/source/entry.mjs';

const json = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const hostContract = name => json('../../../packages/plugin-contracts/src/' + name + '-remote.json');
const manifest = await json('../manifest.json');
const provider = { pluginId: 'test-provider', instanceId: 'test-instance', revision: 'test-revision' };

function tool(contract, method) {
  const entry = contract.mcp.tools.find(item => item.method === method);
  return { kind: 'tools', serviceId: contract.serviceId, version: contract.version, provider, entry,
    inputSchema: contract.methods[method].input, outputSchema: contract.methods[method].output };
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

test('current collection, playback, audio and source contracts work through the packaged MCP endpoint', async () => {
  const port = await freePort(), cleanup = [], calls = [];
  const token = 'mock-local-test-token-0000000000000001';
  const [sources, queue, audio, favorites, playlists, playback] = await Promise.all(
    ['sources', 'playback-queue', 'audio-output', 'favorite', 'playlist', 'playback'].map(hostContract));
  const items = [tool(sources,'search'),tool(sources,'downloadMusic'),tool(queue,'readQueue'),tool(audio,'setVolume'),
    tool(favorites,'favorites'),tool(playlists,'playlists'),tool(playback,'readState'),
    tool(playback,'playTrackById'),tool(playback,'seek')];
  const payload = { tracks: [{ id: 'demo' }], nextCursor: null };
  const queued = { entries: [], currentIndex: null };
  const saved = { tracks: [{ id: 7 }] }, groups = [{ id: 'demo', name: 'Sample playlist', tracks: [] }];
  const state = { currentPath: null, position: 0, isPlaying: false, volume: .5, speed: 1 };
  const ctx = {
    get(key) {
      assert.equal(key, 'mono.host');
      return { async request(method, params) {
        if (method === 'config.get') return { value: { port, accessToken: token, requestTimeoutMs: 5000 } };
        assert.equal(method, 'services.catalog');
        assert.deepEqual(params, { after: null });
        return { items, nextCursor: null };
      } };
    },
    effect(factory) { cleanup.push(factory()); },
    provide() {},
    remote: {
      expose() {},
      async $mount({ namespace, methods, expectedProvider }) {
        assert.deepEqual(expectedProvider, provider);
        return Object.fromEntries(methods.map(method => [method, async args => {
          calls.push([namespace, method, args]);
          if (method === 'search') return JSON.stringify(payload);
          if (method === 'readQueue') return queued;
          if (method === 'downloadMusic') return { taskId: 'demo' };
          if (method === 'favorites') return saved;
          if (method === 'playlists') return groups;
          if (method === 'readState') return state;
          if (['setVolume', 'playTrackById', 'seek'].includes(method)) return null;
          assert.fail('Unexpected method');
        }]));
      },
      async $unmount() {},
    },
  };
  await plugin.apply(ctx);
  try {
    const url = 'http://127.0.0.1:' + port + '/mcp';
    const headers = { accept: 'application/json, text/event-stream', 'content-type': 'application/json',
      authorization: 'Bearer ' + token };
    const unauthorized = await fetch(url, { method: 'POST', headers: { ...headers, authorization: 'Bearer wrong' }, body: '{}' });
    assert.equal(unauthorized.status, 401);
    let id = 0;
    async function rpc(method, params) {
      const response = await fetch(url, { method: 'POST', headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
      const body = await response.text();
      assert.equal(response.status, 200, body);
      const message = response.headers.get('content-type').startsWith('text/event-stream')
        ? JSON.parse(body.split('\n').find(line => line.startsWith('data: ')).slice(6))
        : JSON.parse(body);
      assert.equal(message.error, undefined, JSON.stringify(message));
      return message.result;
    }
    const init = await rpc('initialize', { protocolVersion:'2025-11-25', capabilities:{}, clientInfo:{name:'mono-test',version:'1'} });
    assert.equal(init.serverInfo.version, manifest.version);
    headers['MCP-Protocol-Version'] = init.protocolVersion;
    const listing = (await rpc('tools/list', {})).tools;
    assert.deepEqual(listing.map(t => t.name), items.map(x => x.entry.name));
    assert.deepEqual(listing[0].inputSchema, sources.methods.search.input);
    assert.equal(listing[0].outputSchema, undefined);
    assert.deepEqual(listing[2].outputSchema, queue.methods.readQueue.output);
    const find = (method, args) => rpc('tools/call', { name: items.find(x => x.entry.method === method).entry.name, arguments: args });
    const search = await find('search', { keyword: 'demo', sourceId: 'demo', capability:'music' });
    assert.equal(search.content[0].text, JSON.stringify(payload));
    assert.deepEqual((await find('readQueue', {})).structuredContent, queued);
    assert.deepEqual((await find('downloadMusic', {sourceId:'demo',trackId:'demo'})).structuredContent, { taskId: 'demo' });
    assert.equal((await find('setVolume', { volume: .5 })).content[0].text, 'null');
    assert.deepEqual((await find('favorites', {})).structuredContent, saved);
    const playlistResult = await find('playlists', {});
    assert.deepEqual(JSON.parse(playlistResult.content[0].text), groups);
    assert.equal(playlistResult.structuredContent, undefined);
    assert.deepEqual((await find('readState', {})).structuredContent, state);
    assert.equal((await find('playTrackById', { trackId: 7 })).content[0].text, 'null');
    assert.equal((await find('seek', { seconds: 12.25 })).content[0].text, 'null');
    assert.deepEqual(calls.slice(-5), [
      [favorites.serviceId, 'favorites', {}], [playlists.serviceId, 'playlists', {}],
      [playback.serviceId, 'readState', {}], [playback.serviceId, 'playTrackById', { trackId: 7 }],
      [playback.serviceId, 'seek', { seconds: 12.25 }],
    ]);
    assert.equal(listing.some(t => /__(addFavorite|removeFavorite|deletePlaylist|editPlaylistTracks)$/.test(t.name)), false);
  } finally {
    for (const stop of cleanup.reverse()) await stop();
  }
});
