import type { PageClient } from '../connection/client';
import type { RemoteClient } from '../../../packages/plugin-contracts/src/remote-client';
import { createPluginConfig } from './client';

export interface StoredImage {
  kind?: string;
  id: string;
  name: string;
  size: number;
  mime: string;
  align: string;
  verticalAlign: string;
  scale: number;
  opacity: number;
}

const area = 'covers';
const chunkSize = 32768;
const maxSize = 16 * 1024 * 1024;

export function readStoredImages(value: unknown): StoredImage[] {
  if (typeof value !== 'string') return [];
  try {
    const images: unknown = JSON.parse(value);
    return Array.isArray(images) ? images.filter(image => image &&
      typeof image.id === 'string' && typeof image.name === 'string' &&
      Number.isInteger(image.size) && image.size > 0 && image.size <= maxSize &&
      /^image\/(?:png|jpeg|webp|gif)$/.test(image.mime)).slice(0, 16) : [];
  } catch { return []; }
}

export async function connectStoredImages(client: PageClient & { remote: RemoteClient }, permissions: string[], options: { single?: boolean; sources?: Array<{ kind?: string; key: string; active?: string; fallback: string }> }, scopedConfig?: Pick<ReturnType<typeof createPluginConfig>, 'get' | 'set'>) {
  if (!permissions.includes('services.call') || !permissions.includes('storage.files.read')) return;
  const canEdit = ['storage.files.write', 'storage.files.delete', 'config.read', 'config.write']
    .every(permission => permissions.includes(permission));
  const storage = await client.remote.$mount({
    namespace: 'mono.file-storage-host-service',
    methods: canEdit ? ['readChunk', 'begin', 'writeChunk', 'commit', 'abort', 'delete'] : ['readChunk'],
  });
  const config = scopedConfig ?? createPluginConfig(client);

  async function change(update: (images: StoredImage[]) => StoredImage[], source?: { key: string; active?: string; fallback: string; kind?: StoredImage['kind'] }) {
    const snapshot = await config.get();
    const previous = readStoredImages(snapshot.value.canvasImages);
    const images = update(previous);
    await config.set(snapshot, { ...snapshot.value, canvasImages: JSON.stringify(images),
      ...(source ? { [source.key]: images.some(image => image.kind === source.kind)
        ? source.active ?? snapshot.value[source.key] ?? source.fallback : source.fallback } : {}) });
    return previous;
  }
  const sourceFor = (kind?: string) => options.sources?.find(source => source.kind === kind);

  return {
    canEdit,
    async load(image: StoredImage) {
      let binary = '';
      while (binary.length < image.size) {
        const offset = binary.length;
        const chunk = await storage.readChunk<{ dataBase64: string; nextOffset: number; eof: boolean }>({
          area, id: image.id, offset, maxBytes: chunkSize,
        });
        binary += atob(chunk.dataBase64);
        if (binary.length !== chunk.nextOffset || binary.length <= offset || binary.length > image.size ||
          chunk.eof !== (binary.length === image.size)) throw new Error('画布图片数据不完整');
      }
      return { id: image.id, name: image.name, kind: image.kind, url: `data:${image.mime};base64,${btoa(binary)}` };
    },
    async add(file: File, kind?: StoredImage['kind']) {
      if (!canEdit) return;
      if (!/^image\/(?:png|jpeg|webp|gif)$/.test(file.type) || file.size <= 0 || file.size > maxSize) {
        throw new Error('请选择 16 MB 以内的 PNG、JPEG、WebP 或 GIF 图片');
      }
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      const { uploadId } = await storage.begin<{ uploadId: string }>({ area, name: file.name, size: file.size });
      let id: string | undefined;
      try {
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          const bytes = new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer());
          await storage.writeChunk({ uploadId, offset, dataBase64: btoa(String.fromCharCode(...bytes)) });
        }
        id = (await storage.commit<{ id: string }>({ uploadId })).id;
        const image = { id, name: file.name, size: file.size, mime: file.type, align: 'center', verticalAlign: 'center', scale: 1, opacity: 1, kind };
        const previous = await change(images => {
          if (options.single) return [...images.filter(item => item.kind !== kind), image];
          if (images.length >= 16) throw new Error('最多可保存 16 张图片');
          return [...images, image];
        }, sourceFor(kind));
        if (options.single) await Promise.allSettled(previous.filter(item => item.kind === kind).map(image => storage.delete({ area, id: image.id })));
        return id;
      } catch (error) {
        if (id) await storage.delete({ area, id }).catch(() => {});
        else await storage.abort({ uploadId }).catch(() => {});
        throw error;
      }
    },
    async remove(id: string, kind?: StoredImage['kind']) {
      if (!canEdit) return;
      const source = sourceFor(kind);
      await change(images => images.filter(image => image.id !== id), source && { ...source, active: undefined });
      await storage.delete({ area, id });
    },
    async update(id: string, patch: Partial<Pick<StoredImage, 'align' | 'verticalAlign' | 'scale' | 'opacity'>>) {
      if (!canEdit) return;
      await change(images => images.map(image => image.id === id ? { ...image, ...patch } : image));
    },
  };
}
