import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from '../management/call';
import type {} from '../loader/clientPackages';
import type { PluginManifest } from '../../../packages/plugin-contracts/src/index';

export interface HostPackage {
  manifest: PluginManifest;
  trust:'builtin'|'trusted-external'|'untrusted';
  revision: string;
  desired: 'enabled' | 'disabled';
  dataVersion: number;
  grants: string[];
}
export const listHostPackages = (ctx: Pick<Context, 'get'>): Promise<HostPackage[]> => pluginManagementCall(ctx, 'listPackages', {});
export const readHostPluginReadme = (ctx: Pick<Context, 'get'>, item: HostPackage): Promise<string | null> =>
  pluginManagementCall(ctx, 'readReadme', { pluginId: item.manifest.id, revision: item.revision });
type InstalledPackage = { pluginId: string; revision: string };

async function overwriteHostPackage(
  ctx: Pick<Context, 'get'>,
  method: 'install' | 'installMarketPackage',
  params: Record<string, string>,
): Promise<InstalledPackage> {
  const options = { timeoutMs: 30_000 };
  const prepared = await pluginManagementCall<InstalledPackage>(ctx, method, { ...params, prepare: true }, options);
  const previous = (await listHostPackages(ctx)).find(item => item.manifest.id === prepared.pluginId);
  const commit = () => pluginManagementCall<InstalledPackage>(ctx, method, { ...params, expectedRevision: prepared.revision }, options);
  return previous ? retireClientFor(ctx, previous, commit, prepared.revision) : commit();
}

export const installHostPackage = (ctx: Pick<Context, 'get'>, path: string): Promise<InstalledPackage> =>
  overwriteHostPackage(ctx, 'install', { path });
export const installMarketPackage = (
  ctx: Pick<Context, 'get'>, params: { pluginId: string; version: string; channel: 'stable' | 'experimental' },
): Promise<InstalledPackage> => overwriteHostPackage(ctx, 'installMarketPackage', params);
export const authorizeHostPackage = (ctx: Pick<Context, 'get'>, item: HostPackage, permissions: string[]): Promise<void> =>
  pluginManagementCall(ctx, 'authorize',{pluginId:item.manifest.id,revision:item.revision,permissions});
function retireClientFor<T>(ctx: Pick<Context, 'get'>, item: HostPackage, action: () => Promise<T>, replacementRevision?: string): Promise<T> {
  return ctx.get('mono.client-packages.control')?.mutate(item, action, replacementRevision) ?? action();
}
export const disableHostPackage = (ctx: Pick<Context, 'get'>, item: HostPackage): Promise<void> =>
  retireClientFor(ctx, item, () => pluginManagementCall(ctx, 'disable',{pluginId:item.manifest.id,revision:item.revision}));
export const uninstallHostPackage = (ctx: Pick<Context, 'get'>, item: HostPackage): Promise<{cleanupPending:boolean}> =>
  retireClientFor(ctx, item, () => pluginManagementCall(ctx, 'uninstall',{pluginId:item.manifest.id,revision:item.revision}));
