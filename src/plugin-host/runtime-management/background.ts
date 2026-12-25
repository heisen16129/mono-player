import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from '../management/call';
import type {HostPackage} from '../package-management/packages';
export interface HostInstance{pluginId:string;instanceId:string;revision:string;state:string;hostOwned:boolean}
export const startBackground=(ctx:Pick<Context, 'get'>,item:HostPackage):Promise<Pick<HostInstance,'pluginId'|'instanceId'|'revision'>>=>pluginManagementCall(ctx,'startBackground',{pluginId:item.manifest.id,revision:item.revision});
export const stopBackground=(ctx:Pick<Context, 'get'>,instance:HostInstance):Promise<boolean>=>pluginManagementCall(ctx,'stopBackground',{pluginId:instance.pluginId,instanceId:instance.instanceId,revision:instance.revision});
export function canStartBackground(item:HostPackage){
 const supported=item.manifest.modules.some(module=>module.runtime==='host-js' && module.http===true && Boolean(module.remoteContract))
   && item.grants.includes('runtime.host-js.execute');
 return item.desired==='enabled' && item.dataVersion===item.manifest.dataVersion && supported;
}
