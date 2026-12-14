import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from '../management/call';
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
export const installHostPackage = (ctx: Pick<Context, 'get'>, path: string): Promise<{pluginId:string;revision:string}> => pluginManagementCall(ctx, 'install',{path});
export const authorizeHostPackage = (ctx: Pick<Context, 'get'>, item: HostPackage, permissions: string[]): Promise<void> =>
  pluginManagementCall(ctx, 'authorize',{pluginId:item.manifest.id,revision:item.revision,permissions});
export const disableHostPackage = (ctx: Pick<Context, 'get'>, item: HostPackage): Promise<void> =>
  pluginManagementCall(ctx, 'disable',{pluginId:item.manifest.id,revision:item.revision});
export const uninstallHostPackage = (ctx: Pick<Context, 'get'>, item: HostPackage): Promise<{cleanupPending:boolean}> =>
  pluginManagementCall(ctx, 'uninstall',{pluginId:item.manifest.id,revision:item.revision});
