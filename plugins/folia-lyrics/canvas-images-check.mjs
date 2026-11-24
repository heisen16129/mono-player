import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { File } from 'node:buffer';
import { imageControls } from './animationGroups.mjs';

const result = await build({ entryPoints: ['src/plugins/plugin-config/imageStorage.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { connectStoredImages, readStoredImages } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
globalThis.createImageBitmap = async () => ({ close() {} });
let data = [];
let value = { canvasImages: '[]', cameraIntensity: 1.5 };
let revision = 0;
let deleted = false;
let nextId = 0;
const storage = {
  begin: async () => ({ uploadId: 'upload' }),
  writeChunk: async ({ offset, dataBase64 }) => {
    assert.equal(offset, data.length);
    data.push(...Buffer.from(dataBase64, 'base64'));
    return { written: data.length };
  },
  commit: async () => ({ id: `b1f8edd8-dafa-4f13-a221-${String(++nextId).padStart(12, '0')}` }),
  readChunk: async ({ offset, maxBytes }) => {
    const nextOffset = Math.min(offset + maxBytes, data.length);
    return { dataBase64: Buffer.from(data.slice(offset, nextOffset)).toString('base64'), nextOffset, eof: nextOffset === data.length };
  },
  delete: async () => { deleted = true; },
};
const client = {
  remote: { $mount: async () => storage },
  request: async (method, params) => {
    if (method === 'config.set') {
      assert.equal(params.revision, revision);
      value = params.value;
      revision++;
    }
    return { value, revision, packageRevision: 'fixture' };
  },
};
const permissions = ['services.call', 'storage.files.read', 'storage.files.write', 'storage.files.delete', 'config.read', 'config.write'];
const sources = mode => imageControls[mode].filter(control => control.source)
  .map(({ kind, source }) => ({ kind, ...source, active: source.custom }));
const editor = await connectStoredImages(client, permissions, { sources: sources('tempera') });
const payload = Uint8Array.from({ length: 70000 }, (_, i) => i % 255);
await editor.add(new File([payload], 'test.png', { type: 'image/png' }));
const [image] = readStoredImages(value.canvasImages);
assert.equal(value.cameraIntensity, 1.5);
assert.equal((await editor.load(image)).url, 'data:image/png;base64,' + Buffer.from(payload).toString('base64'));
await editor.update(image.id, { align: 'left', scale: .5 });
assert.equal(readStoredImages(value.canvasImages)[0].align, 'left');
await editor.remove(image.id);
assert.equal(value.canvasImages, '[]');
assert.equal(deleted, true);
console.log('Canvas images upload, read, edit and delete passed');

const portrait = await connectStoredImages(client, permissions, { single: true, sources: sources('monet') });
data = [];
await portrait.add(new File([payload], 'portrait.png', { type: 'image/png' }));
assert.equal(value.portraitSource, 'custom');
data = [];
await portrait.add(new File([payload], 'replacement.png', { type: 'image/png' }));
assert.equal(readStoredImages(value.canvasImages).length, 1);
assert.equal(readStoredImages(value.canvasImages)[0].name, 'replacement.png');
assert.equal(value.portraitSource, 'custom');
await portrait.remove(readStoredImages(value.canvasImages)[0].id);
assert.equal(value.portraitSource, 'cover');
console.log('Monet portrait upload, replacement and cover fallback passed');

const cappella = await connectStoredImages(client, permissions, { sources: sources('cappella') });
data = [];
await cappella.add(new File([payload], 'avatar.png', { type: 'image/png' }), 'avatar');
data = [];
await cappella.add(new File([payload], 'emoji.png', { type: 'image/png' }), 'emoji');
const [avatar, emoji] = readStoredImages(value.canvasImages);
assert.equal(value.avatarSource, 'custom');
assert.equal(value.emojiPackSource, 'custom');
assert.equal((await cappella.load(emoji)).kind, 'emoji');
await cappella.remove(avatar.id, 'avatar');
assert.equal(value.avatarSource, 'cover');
assert.equal(value.emojiPackSource, 'custom');
assert.deepEqual(readStoredImages(value.canvasImages), [emoji]);
await cappella.remove(emoji.id, 'emoji');
assert.equal(value.emojiPackSource, 'builtin');
console.log('Cappella avatar and emoji storage and independent fallbacks passed');
