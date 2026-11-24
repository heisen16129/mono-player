import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from './pluginManagement';
import type { ConfigSnapshot,ConfigValues } from '../../packages/plugin-contracts/src/config';
import type { HostPackage } from './pluginHostPackages';

export const getHostPluginConfig = (ctx: Pick<Context, 'get'>, item:HostPackage):Promise<ConfigSnapshot> =>
  pluginManagementCall(ctx, 'getConfig',{pluginId:item.manifest.id,packageRevision:item.revision});
export const saveHostPluginConfig = (ctx: Pick<Context, 'get'>, item:HostPackage,snapshot:ConfigSnapshot,value:ConfigValues):Promise<ConfigSnapshot> =>
  pluginManagementCall(ctx, 'saveConfig',{pluginId:item.manifest.id,packageRevision:snapshot.packageRevision,revision:snapshot.revision,value});
