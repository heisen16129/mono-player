import modelManifest from '@folia-model-manifest';

export async function readFoliaModel<T extends { bytes: number }>(file: File, name: 'htdemucs' | 'beat_this') {
  const model = modelManifest.models.find(entry => entry.name === name)!;
  if (file.size !== model.bytes) throw new Error(`请选择当前 Folia 版本的 ${model.file}。`);
  if (!globalThis.crypto?.subtle) throw new Error('当前页面无法验证模型文件。');
  const buffer = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== model.sha256) throw new Error(`模型校验失败，请选择 Folia 原版 ${model.file}。`);

  const view = new DataView(buffer);
  const end = buffer.byteLength - 16;
  const offset = Number(view.getBigUint64(end + 8, true));
  const decoder = new TextDecoder();
  if (decoder.decode(new Uint8Array(buffer, end, 8)) !== 'FOLIABTW' || offset <= 0 || offset >= end) {
    throw new Error('无法读取 Folia 模型格式。');
  }
  const manifest: T = JSON.parse(decoder.decode(new Uint8Array(buffer, offset, end - offset)));
  if (manifest.bytes !== offset) throw new Error('Folia 模型文件不完整。');
  return { weights: new Uint8Array(buffer, 0, offset), manifest };
}

