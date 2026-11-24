import type { FileStorage } from '../../../packages/plugin-contracts/src/storage-files';
import type { FileSelectionOptions } from '../../../packages/plugin-contracts/src/file-operations';

export async function selectMediaPreview(files: FileStorage, options: FileSelectionOptions) {
  const entries = await files.selectFiles({ ...options, multiple: false });
  let resource: Awaited<ReturnType<FileStorage['openResource']>> | undefined;
  try {
    const entry = entries?.[0];
    if (!entry || options.signal?.aborted) return null;
    resource = await files.openResource(entry.id);
    const previewUrl = resource.url;
    if (options.signal?.aborted) { await resource?.close(); return null; }
    let closed = false;
    const close = async () => { if (closed) return; closed = true; await resource?.close(); resource = undefined; };
    return { path: entry.path, previewUrl, close };
  } catch (error) {
    await resource?.close().catch(() => {});
    throw error;
  } finally {
    await Promise.all((entries ?? []).map(entry => files.releaseEntry(entry.id).catch(() => {})));
  }
}

export async function selectCoverPath(files: FileStorage) {
  const entries = await files.selectFiles({ multiple: false, filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp'] }] });
  try {
    return entries?.[0] ? await files.readImage(entries[0].id) : null;
  } finally {
    await Promise.all((entries ?? []).map(entry => files.releaseEntry(entry.id).catch(() => {})));
  }
}

/** Transitional path handoff for businesses whose persistent references are not migrated yet. */
export async function selectFolderPath(files: FileStorage, title: string, signal?: AbortSignal) {
  const entries = await files.selectFolders({ title, multiple: false, signal });
  await Promise.all((entries ?? []).map(entry => files.releaseEntry(entry.id).catch(() => {})));
  return signal?.aborted ? null : entries?.[0]?.path ?? null;
}
