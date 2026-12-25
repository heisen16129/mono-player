import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createQuickJsMedia } from '../plugins/miot/backend/quickjs/media.mjs';
import { resolveMediaHost } from '../plugins/miot/backend/mono/network.mjs';

// No actual speaker, network, or track file is used in this test.
globalThis.randomUuid = randomUUID;
let speaker = 'http://172.18.0.1:17843';
let calls = 0, head = null;
const transcodes = [];
const token = 'fake-capability';
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => { head = { url, options }; return { ok: true }; };
try {
  const media = createQuickJsMedia({
    library: { monoId: async id => id },
    catalog: { readMediaTrack: async id => ({ id }) },
    artwork: { get: async () => null },
    localOrigin: 'http://127.0.0.1:17843',
    speakerOrigin: () => speaker,
    mediaToken: token,
    hostRequest: async (method, params) => {
      calls++;
      if (method === 'media.prepareTrack') {
        assert.equal(params.trackId, 7);
        return { key: 'prepared-file-key' };
      }
      assert.equal(method, 'services.call');
      assert.equal(params.serviceId, 'mono.audio-transcode-host-service');
      assert.equal(params.method, 'prepareStream');
      transcodes.push(params.params);
      return { key: 'service-stream-key-' + transcodes.length, preflight: !!params.params.source.trackId && params.params.options.seek > 0 };
    },
    refreshAddresses: async () => { speaker = 'http://192.168.2.114:17843'; },
  });
  const link = await media.prepareMediaUrl(speaker + '/api/v1/songs/7/play');
  const url = new URL(link);
  assert.equal(url.origin, speaker);
  assert.match(url.pathname, /^\/api\/v1\/streams\/[a-f0-9]{32}$/);
  assert.equal(url.searchParams.get('access_token'), token);
  assert.equal(calls, 1);
  const selection = await media.open({ path: url.pathname, query: url.search });
  assert.equal(selection.kind, 'prepared');
  assert.equal(selection.key, 'prepared-file-key');
  await media.open({ path: url.pathname, query: url.search });
  assert.equal(calls, 1, 'fetching the issued stream must not query Mono');
  const seek = new URL(await media.prepareMediaUrl(speaker + '/api/v1/songs/7/play?seek=1&format=mp3'));
  assert.match(seek.pathname, /^\/api\/v1\/seek\/[a-f0-9]{32}\.mp3$/);
  assert.equal(head.options.method, 'HEAD');
  assert.equal(new URL(head.url).searchParams.get('access_token'), token);
  assert.deepEqual(await media.open({ path: seek.pathname, query: seek.search }), { kind: 'transcoded', key: 'service-stream-key-1' });
  assert.deepEqual(transcodes[0], { source: { trackId: 7 }, options: { seek: 1, speed: 1, normalize: false } });
  assert.equal(calls, 2);
  const speed = new URL(await media.prepareMediaUrl(speaker + '/api/v1/songs/7/play?speed=1.5&normalize=1'));
  assert.deepEqual(await media.open({path:speed.pathname,query:speed.search}), {kind:'transcoded',key:'service-stream-key-2'});
  assert.deepEqual(transcodes[1], {source:{trackId:7},options:{seek:0,speed:1.5,normalize:true}});
  assert.equal(calls, 3);
  const proxy = media.registerProxy('https://audio.example.invalid/track');
  const proxyResult = await media.open({ path: '/api/v1/proxy/' + proxy, query: 'access_token=' + token + '&format=mp3' });
  assert.deepEqual(proxyResult, { kind: 'transcoded',key:'service-stream-key-3' });
  assert.deepEqual(transcodes[2], {source:{url:'https://audio.example.invalid/track'},options:{seek:0,speed:1,normalize:false}});
  assert.deepEqual(await media.open({ path: '/api/v1/proxy/' + proxy, query: 'access_token=' + token + '&format=mp3' }),proxyResult);
  assert.equal(calls, 4);
  // An automatic choice never pins a still-present virtual adapter; manual is preserved.
  const addresses = [speaker, 'http://172.18.0.1:17843'];
  assert.equal(resolveMediaHost({ server_host_mode: 'auto', server_host: addresses[1] }, addresses), addresses[0]);
  assert.equal(resolveMediaHost({ server_host_mode: 'manual', server_host: addresses[1] }, addresses), addresses[1]);
  media.close();
  assert.equal(await media.open({ path: url.pathname, query: url.search }), null);
  console.log('MIOT_PREPARED_MEDIA_PASS');
} finally {
  globalThis.fetch = originalFetch;
}
