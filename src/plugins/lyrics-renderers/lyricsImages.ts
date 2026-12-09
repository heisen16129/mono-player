import { HOST_API_VERSION } from '../../../packages/plugin-contracts/src';
import { connectStoredImages, readStoredImages } from '../plugin-config/imageStorage';
import type { LyricsImageControl } from '../../../packages/plugin-contracts/src/lyrics-style';
import type { ConfigSnapshot, ConfigValues } from '../../../packages/plugin-contracts/src/config';
import { createLyricsPageSession } from '../../plugin-host/pages/lyricsSession';
import { pluginPageHost } from '../../plugin-host/pages/host';
import { startLyricsSettings } from './services/pages';
import { createPageGateway } from '../remote-client/pageGateway';
import { createPluginConfig } from '../plugin-config/client';
import { createRemoteClient } from '../remote-client/client';
import type { PageClient } from '../connection/client';

export async function withLyricsImages<T>(packageId: string, styleKey: string, control: LyricsImageControl,
  action: (editor: NonNullable<Awaited<ReturnType<typeof connectStoredImages>>>, images: ReturnType<typeof readStoredImages>) => Promise<T>) {
  const session = createLyricsPageSession(packageId, { ...pluginPageHost, start: startLyricsSettings }, 'settings');
  let remote: ReturnType<typeof createRemoteClient> | undefined;
  try {
    await session.start();
    await session.ready();
    const client: PageClient = {
      request: <T>(method: string, params: unknown) => session.dispatch({ method, params, apiVersion: HOST_API_VERSION, requestId: crypto.randomUUID() }) as Promise<T>,
      close: () => { void session.close(); },
      subscribe: async () => { throw new Error('素材操作不使用订阅'); },
    };
    const base = createPluginConfig(client);
    const decode = (snapshot: ConfigSnapshot) => ({
      ...snapshot, value: { ...JSON.parse(String(snapshot.value[styleKey] ?? '{}')),
        canvasImages: snapshot.value[control.storageKey] },
    });
    const config = {
      async get() { return decode(await base.get()); },
      async set(snapshot: ConfigSnapshot, value: ConfigValues) {
        const current = await base.get();
        const { canvasImages, ...settings } = value;
        return decode(await base.set({ ...current, revision: snapshot.revision },
          { ...current.value, [styleKey]: JSON.stringify(settings), [control.storageKey]: canvasImages }));
      },
    };
    remote = createRemoteClient(createPageGateway(client));
    const { permissions } = await client.request<{ permissions: string[] }>('host.describe', {});
    const sources = control.source ? [{ ...control.source, active: control.source.custom, kind: control.kind }] : undefined;
    const editor = await connectStoredImages({ ...client, remote }, permissions, { single: control.single, sources }, config);
    if (!editor) throw new Error('请授予插件素材读取权限');
    return await action(editor, readStoredImages((await config.get()).value.canvasImages)
      .filter(image => image.kind === control.kind));
  } finally {
    await remote?.$close().catch(console.warn);
    await session.close();
  }
}
