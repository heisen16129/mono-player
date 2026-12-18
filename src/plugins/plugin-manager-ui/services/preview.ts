import type { Context } from '@deepseek-ai/cordis';
import type { HostPackage } from '../../../plugin-host/package-management/packages';
import { standalonePluginPage } from '../utils/pluginPages';

export type OpenPackageRequest = Readonly<{ pluginId: string; pageId: string; revision?: string }>;
type Opener = (request: OpenPackageRequest) => Promise<void>;

export function resolvePackagePreview(packages: readonly HostPackage[], request: OpenPackageRequest) {
  const item = packages.find(entry => entry.manifest.id === request.pluginId);
  if (!item || standalonePluginPage(item.manifest)?.id !== request.pageId) throw { code: 'NOT_FOUND' };
  if (item.desired !== 'enabled' || (request.revision && item.revision !== request.revision)) throw { code: 'PLUGIN_DISABLED' };
  if (item.dataVersion !== item.manifest.dataVersion) throw { code: 'CONFLICT' };
  return item;
}

export function createPluginManagerPreview(validate: (request: OpenPackageRequest) => Promise<void> | void) {
  const openers = new Set<Opener>();
  return {
    attach(open: Opener) {
      openers.add(open);
      return () => { openers.delete(open); };
    },
    async open(request: OpenPackageRequest, reveal: () => Promise<void> | void) {
      await validate(request);
      if (!openers.size) await reveal();
      const open = [...openers].at(-1);
      if (!open) throw { code: 'SERVICE_UNAVAILABLE' };
      await open(request);
    },
  };
}

export type PluginManagerPreview = ReturnType<typeof createPluginManagerPreview>;
export function getPluginManagerPreview(ctx: Pick<Context, 'get'>) {
  return ctx.get('mono.plugin-manager-ui.preview');
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.plugin-manager-ui.preview': PluginManagerPreview }
}
