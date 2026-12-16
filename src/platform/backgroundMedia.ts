import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../plugins/remote-client/service';
import type { RemoteNamespace } from '../../packages/plugin-contracts/src/remote-client';
import * as contract from '../../packages/plugin-contracts/src/background-media-remote.json';
import { imageDisplaySource } from './resources';

export type BackgroundSlot = 'media' | 'wallpaperMedia' | 'wallpaperPreview';
export interface BackgroundProfile { styleId: string; backgroundId: string }
export interface BackgroundResource { url: string; path: string; close(): Promise<void> }
export interface BackgroundMedia {
  configured(slot: BackgroundSlot, profile?: BackgroundProfile): Promise<BackgroundResource>;
  wallpaperPreview(projectId: string): Promise<BackgroundResource>;
  theme(themeId: string, slot: 'preview' | 'background', source?: string): Promise<BackgroundResource>;
}
export function createBackgroundMedia(ctx: Context | RemoteContext): BackgroundMedia {
  let client: Promise<RemoteNamespace> | undefined;
  let active = true;
  ctx.effect(() => () => { active = false; });
  async function open(method: string, params: unknown) {
    if (!active) throw Error('Background media consumer has stopped');
    if (!client) {
      const pending = (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: Object.keys(contract.methods) });
      client = pending;
      void pending.catch(() => { if (client === pending) client = undefined; });
    }
    const remote = await client;
    if (!active) throw Error('Background media consumer has stopped');
    const result = await remote[method]<{ id: string; url: string; path: string }>(params);
    let closed = false;
    const close = async () => { if (closed) return; closed = true; await remote.closeResource({ id: result.id }); };
    if (!active) { await close().catch(() => {}); throw Error('Background media consumer has stopped'); }
    return { url: result.url, path: result.path, close };
  }
  return {
    configured: (slot, profile) => open('openConfigured', { slot, ...profile }),
    wallpaperPreview: projectId => open('openWallpaperPreview', { projectId }),
    async theme(themeId, slot, source) {
      if (!active) throw Error('Background media consumer has stopped');
      const direct = imageDisplaySource(source);
      return direct ? { url: direct, path: source!, async close() {} } : open('openTheme', { themeId, slot });
    },
  };
}
