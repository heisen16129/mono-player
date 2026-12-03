import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createProvider } from '../adapter.mjs';
import request from '../http.mjs';

const require = createRequire(import.meta.url);
const Ajv = require('ajv');
const ajv = new Ajv({ strict: false });
const schemas = {};
for (const name of ['music', 'lyrics']) schemas[name] = JSON.parse(await readFile(new URL(`../../../packages/plugin-contracts/schemas/${name}-provider.json`, import.meta.url), 'utf8'));
const manifest = JSON.parse(await readFile(new URL('../../nairocy-kuwo/manifest.json', import.meta.url), 'utf8'));
globalThis.sha256Hex = value => createHash('sha256').update(value).digest('hex');
globalThis.normalizeHttpUrl = value => {
  try { const url = new URL(value); return /^https?:$/u.test(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
};
function valid(schema, value) {
  const validate = ajv.compile(schema);
  assert.equal(validate(value), true, JSON.stringify(validate.errors));
}
const raw = { id: 123, rid: '123', title: '测试曲', artist: '测试歌手', album: '测试专辑', duration: 123, artwork: 'https://example.com/cover.jpg', nativeField: { keep: true } };

test('search preserves native data, obeys limit and continues within a native page', async () => {
  const pages = [];
  const provider = createProvider({ search: async (keyword, page, type) => {
    pages.push([keyword, page, type]);
    return { data: page === 1 ? [raw, { ...raw, id: 124 }, { ...raw, id: 125 }] : [{ ...raw, id: 126 }], isEnd: page === 2 };
  } }, manifest);
  const first = await provider.search({ keyword: '测试', limit: 2 });
  valid(schemas.music.search.output, first);
  assert.strictEqual(first.tracks[0].sourceRaw, raw);
  assert.equal(first.tracks[0].id, '123');
  assert.deepEqual(first.tracks[0].artists, ['测试歌手']);
  assert.equal('detail' in first.tracks[0], false);
  const second = await provider.search({ keyword: '测试', limit: 2, cursor: first.nextCursor });
  assert.deepEqual(second.tracks.map(track => track.id), ['125']);
  const third = await provider.search({ keyword: '测试', limit: 2, cursor: second.nextCursor });
  assert.deepEqual(third.tracks.map(track => track.id), ['126']);
  assert.equal(third.nextCursor, null);
  assert.deepEqual(pages.map(row => row[1]), [1, 1, 2]);
  await assert.rejects(provider.search({ keyword: '另一个搜索', limit: 2, cursor: first.nextCursor }), /分页/u);
});

test('quality settings match playback options and actual bitrate is not the requested tier', async () => {
  const calls = [];
  const provider = createProvider({ getMediaSource: async (...args) => { calls.push(args); return { url: 'https://example.com/music.mp3?bitrate$320' }; } }, manifest);
  const quality = provider.qualities({ hostConfig: { defaultQuality: 'low' } });
  valid(schemas.music.qualities.output, quality);
  assert.deepEqual(quality.options, manifest.configSchema.fields.defaultQuality.options);
  assert.equal(quality.defaultQuality, 'low');
  const result = await provider.resolveMusic({ track: { id: 'mono-id', sourceRaw: raw }, qualityId: 'high' });
  valid(schemas.music.resolve.output, result);
  assert.equal(result.quality.actualQuality, 'standard');
  assert.strictEqual(calls[0][0], raw);
  assert.equal(calls[0][1], 'high');
  await assert.rejects(provider.resolveMusic({ track: { sourceRaw: raw }, qualityId: 'invalid' }), /不可用/u);
});

test('unknown returned quality is labelled auto instead of claiming lossless', async () => {
  const provider = createProvider({ getMediaSource: async () => ({ url: 'https://example.com/music' }) }, manifest);
  const result = await provider.resolveMusic({ track: { sourceRaw: raw }, qualityId: 'super' });
  assert.equal(result.quality.actualQuality, 'auto');
});

test('lyrics use track.sourceRaw, keep content, and preserve request failures', async () => {
  let input;
  const content = '[00:00.00]测试歌词\n';
  const provider = createProvider({ getLyric: async raw => { input = raw; return { rawLrc: content }; } }, manifest);
  const result = await provider.resolveLyrics({ track: { id: 'different-id', sourceRaw: raw } });
  assert.strictEqual(input, raw);
  assert.equal(result.lyrics[0].content, content);
  valid(schemas.lyrics.resolve.output, result);
  assert.equal(await createProvider({ getLyric: async () => ({ rawLrc: '' }) }, manifest).resolveLyrics({ track: { sourceRaw: raw } }), null);
  await assert.rejects(createProvider({ getLyric: async () => { throw new Error('平台错误 503'); } }, manifest).resolveLyrics({ track: { sourceRaw: raw } }), /平台错误 503/u);
  await assert.rejects(provider.resolveLyrics({ track: { id: '123' } }), /sourceRaw/u);
});

test('HTTP adapter forwards query/body/binary and reports status without timers', async () => {
  const calls = [];
  globalThis.httpRequest = async (url, raw) => {
    const options = JSON.parse(raw); calls.push({ url, options });
    return JSON.stringify(options.binary ? { status: 200, bytes: [1, 2, 3] } : { status: 200, body: '{"ok":true}' });
  };
  assert.deepEqual((await request.get('https://example.com/search', { params: { keyword: '中文' } })).data, { ok: true });
  assert.match(calls[0].url, /keyword=%E4%B8%AD%E6%96%87/u);
  await request.post('https://example.com/api', { id: 123 });
  assert.equal(calls[1].options.body, '{"id":123}');
  assert.deepEqual([...new Uint8Array((await request.get('https://example.com/bytes', { responseType: 'arraybuffer' })).data)], [1, 2, 3]);
  globalThis.httpRequest = async () => JSON.stringify({ status: 503, body: 'unavailable' });
  await assert.rejects(request.get('https://example.com/api'), /HTTP 503/u);
});
