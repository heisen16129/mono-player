import type { createPluginConfig } from '../../src/plugins/plugin-config/client';
import { connectStoredImages, readStoredImages, type StoredImage } from '../../src/plugins/plugin-config/imageStorage';

export type CanvasImage = StoredImage;
export const readCanvasImages = readStoredImages;

export function connectCanvasImages(client: Parameters<typeof connectStoredImages>[0], permissions: string[],
  portrait: boolean, config: Pick<ReturnType<typeof createPluginConfig>, 'get' | 'set'>) {
  return connectStoredImages(client, permissions, { single: portrait,
    sources: portrait ? [{ key: 'portraitSource', active: 'custom', fallback: 'cover' }] : [
      { kind: 'avatar', key: 'avatarSource', active: 'custom', fallback: 'cover' },
      { kind: 'emoji', key: 'emojiPackSource', active: 'custom', fallback: 'builtin' },
    ],
  }, config);
}
