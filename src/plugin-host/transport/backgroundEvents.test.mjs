import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const compile = name => ts.transpileModule(readFileSync(new URL(name, import.meta.url),'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const asUrl = value => 'data:text/javascript,' + encodeURIComponent(value);
const contract = asUrl('export const HOST_API_VERSION=2');
const { createPageEvents } = await import(asUrl(compile('./configEvents.ts').replace("'../../../packages/plugin-contracts/src'", JSON.stringify(contract))));
const { bindLyricsSnapshot } = await import(asUrl(compile('../pages/lyricsSnapshot.ts')));
const { backgroundSnapshotKey, createBackgroundCoverReader } = await import(asUrl(compile('../pages/backgroundCover.ts')));
const tick = () => new Promise(resolve => setImmediate(resolve));
const subscribe = topic => ({ method: 'events.subscribe', params: { topic } });

test('background emits no idle requests, checks each changed value, and stops on revoke', async () => {
  const messages = [], calls = [];
  let value = { cover: 'cover:a', isPlaying: true, options: { speed: .2 } };
  let permissions = ['playback.read', 'files.read'], changed, removed = 0, failed = 0;
  const dispatch = bindLyricsSnapshot(async request => {
    calls.push(request.method);
    return { permissions, methods: [] };
  }, canReadCover => ({ ...value, cover: canReadCover ? value.cover : null }), true);
  const events = createPageEvents({ dispatch, watchBackground(callback) { changed = callback; return () => removed++; } },
    value => messages.push(value), () => failed++);
  assert.deepEqual(await events.dispatch(subscribe('lyrics.background.changed')), value);
  await tick(); await tick();
  assert.deepEqual(calls, ['host.describe']);
  assert.equal(messages.length, 0);
  value = { ...value, isPlaying: false };
  changed();
  await tick();
  assert.equal(messages[0].data.isPlaying, false);
  assert.equal(messages[0].topic, 'lyrics.background.changed');
  value = { ...value, options: { speed: .7 } };
  changed();
  await tick();
  assert.equal(messages.length, 1, 'coalesce while an event is not acknowledged');
  assert.equal(events.acknowledge({ type: 'mono.host.event.ack', apiVersion: 2, sequence: messages[0].sequence }), true);
  await tick();
  assert.equal(messages[1].data.options.speed, .7);
  events.acknowledge({ type: 'mono.host.event.ack', apiVersion: 2, sequence: messages[1].sequence });
  permissions = [];
  changed();
  await tick();
  assert.equal(messages.length, 2);
  assert.equal(removed, 1);
  assert.equal(failed, 1);
  changed();
  await tick();
  assert.equal(calls.length, 4);
});

test('background subscriptions only work on background pages and do not affect configuration events', async () => {
  const events = createPageEvents({
    async dispatch(request) { assert.equal(request.method, 'config.get'); return { revision: 1 }; },
    async watchConfig() { return () => {}; },
  }, () => {}, () => {});
  await assert.rejects(events.dispatch(subscribe('lyrics.background.changed')), { code: 'UNSUPPORTED' });
  assert.deepEqual(await events.dispatch(subscribe('config.changed')), { revision: 1 });
});

test('stable state key and cover cache reuse the same converted image across playback changes', async () => {
  let conversions = 0;
  const read = createBackgroundCoverReader(async path => { conversions++; return 'converted:' + path; });
  assert.equal(await read('blob:a'), 'converted:blob:a');
  assert.equal(await read('blob:a'), 'converted:blob:a');
  assert.equal(await read('blob:b'), 'converted:blob:b');
  assert.equal(conversions, 2);
  const values = { cover: 'same', isPlaying: true, options: { speed: .2, other: 1 } };
  assert.equal(backgroundSnapshotKey(values), backgroundSnapshotKey({ ...values, options: { other: 1, speed: .2 } }));
  assert.notEqual(backgroundSnapshotKey(values), backgroundSnapshotKey({ ...values, isPlaying: false }));
});


test('live lyric appearance publishes only authorized typography and coexists with plugin configuration', async () => {
  const messages = [], calls = [];
  let glow = '#F50A0A', allowed = true, onAppearance, onConfig, removed = 0;
  const snapshot = bindLyricsSnapshot(async request => {
    calls.push(request.method);
    return { permissions: allowed ? ['playback.read','lyrics.read'] : [], methods: [] };
  }, canReadCover => {
    assert.equal(canReadCover, false);
    return { cover: 'private artwork', lines: [{ text: 'lyrics' }], typography: { glow } };
  });
  const events = createPageEvents({
    dispatch: request => request.method === 'config.get' ? Promise.resolve({ revision: 1 }) : snapshot(request),
    async watchConfig(callback) { onConfig = callback; return () => removed++; },
    watchAppearance(callback) { onAppearance = callback; return () => removed++; },
  }, event => messages.push(event), () => {});
  assert.deepEqual(await events.dispatch(subscribe('config.changed')), { revision: 1 });
  assert.deepEqual(await events.dispatch(subscribe('lyrics.appearance.changed')), { glow: '#F50A0A' });
  await tick();
  assert.deepEqual(calls, ['host.describe']);
  glow = '#292929';
  onConfig();
  onAppearance();
  await tick();
  assert.equal(new Set(messages.map(event => event.sequence)).size, 2);
  const change = messages.find(event => event.topic === 'lyrics.appearance.changed');
  assert.deepEqual(change.data, { glow: '#292929' });
  events.acknowledge({ type: 'mono.host.event.ack', apiVersion: 2, sequence: change.sequence });
  allowed = false;
  onAppearance();
  await tick();
  assert.equal(messages.length, 2);
  assert.equal(removed, 2);
});
