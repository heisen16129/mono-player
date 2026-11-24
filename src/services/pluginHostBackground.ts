import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from './pluginManagement';
import type {HostPackage} from './pluginHostPackages';
export interface HostInstance{pluginId:string;instanceId:string;revision:string;state:string;hostOwned:boolean}
export const listHostInstances=(ctx:Pick<Context, 'get'>):Promise<HostInstance[]>=>pluginManagementCall(ctx,'listInstances',{});
export const startBackground=(ctx:Pick<Context, 'get'>,item:HostPackage):Promise<Pick<HostInstance,'pluginId'|'instanceId'|'revision'>>=>pluginManagementCall(ctx,'startBackground',{pluginId:item.manifest.id,revision:item.revision});
export const stopBackground=(ctx:Pick<Context, 'get'>,instance:HostInstance):Promise<boolean>=>pluginManagementCall(ctx,'stopBackground',{pluginId:instance.pluginId,instanceId:instance.instanceId,revision:instance.revision});
export function canStartBackground(item:HostPackage){
 const nodes=item.manifest.modules.filter(module=>module.runtime==='node');
 const module=nodes.length===1?nodes[0]:item.manifest.modules.length===1?item.manifest.modules[0]:undefined;
 if (!module) return false;
 const exports=module.provides??[];
 const music=exports.filter(service=>service.version==='3.0.0').length,lyrics=exports.filter(service=>service.version==='1.0.0' && service.serviceId.endsWith('.lyrics')).length;
 const covers=exports.filter(service=>service.version==='1.0.0' && service.serviceId.endsWith('.covers')).length;
 const nodeServices=module.serviceMode==='generic'
  ? exports.length>=1 && exports.length<=32
  : exports.length>=1 && exports.length<=3 && music<=1 && lyrics<=1 && covers<=1 && music+lyrics+covers===exports.length;
 const supported=module.runtime==='wasm'?exports.length===1 && music===1 && !module.serviceMode:module.runtime==='node' && module.entry.endsWith('.mjs') && item.grants.includes('runtime.node.execute') && nodeServices;
 return item.desired==='enabled' && item.dataVersion===item.manifest.dataVersion && supported && (module.runtime==='node' || !module.requires?.length);
}
