import * as connectionPlugin from '../../connection';
import { Gateway } from '../../remote-client/gateway';
import {bindConnectionTransport} from '../../../plugin-host/transports/context';
import {Context} from '@deepseek-ai/cordis';
import {ownHostData,type HostRequest,type NodeCallContext} from './host-api';
import {createRemoteExports} from '../../remote-provider/node';
export type {NodeCallContext,NodeHostData} from './host-api';
export {createHostPort} from './host-api';
interface Init {entryUrl:string;exports:{serviceId:string;version:string}[]}
export async function activate(init:Init,requestHost?:HostRequest,setup?:(ctx:Context)=>Promise<{context?:Context;close():Promise<void>}>){
 const module=await import(init.entryUrl);
 let ctx=new Context();
 if(requestHost)ctx=bindConnectionTransport(ctx,{receiveRemoteEvents:requestHost.receiveRemoteEvents,request:<T>(method:string,params:unknown,options?:import('../../connection/client').RequestOptions)=>requestHost(method,params,options) as Promise<T>});
 const connectionFiber=requestHost?ctx.plugin(connectionPlugin):undefined;await connectionFiber;
 const gatewayFiber=requestHost?ctx.plugin({ name: 'mono.remote-client', apply(ctx:Context) { new Gateway(ctx); } }):undefined;await gatewayFiber;
 const remotes=createRemoteExports(init.exports,requestHost?ctx.get('mono.remote-client'):undefined);
 let fiber:Awaited<ReturnType<Context['plugin']>>|undefined,active=true;
 const removeHost=requestHost?ctx.provide('mono.host',ownHostData(requestHost,()=>active)):undefined;
 const remoteFiber=ctx.plugin(remotes.plugin);await remoteFiber;
 let services:ReturnType<typeof remotes.seal>;
 let extension: {context?:Context;close():Promise<void>}|undefined;
 try{
  extension=await setup?.(ctx);
  ctx=extension?.context ?? ctx;
  fiber=ctx.plugin(module.default);await fiber;
  services=remotes.seal();
 }catch(error){active=false;try{await fiber?.dispose();}finally{await extension?.close();await remoteFiber.dispose();await gatewayFiber?.dispose();await connectionFiber?.dispose();await removeHost?.();}throw error;}
 return {
  services,
  async call(id:string,method:string,params:unknown,context?:NodeCallContext){
   if(!active)throw Error('UNAVAILABLE');return remotes.call(id,method,params,context);
  },
  async close(){if(!active)return;active=false;try{await fiber?.dispose();}finally{try{await extension?.close();await remoteFiber.dispose();await gatewayFiber?.dispose();await connectionFiber?.dispose();}finally{await removeHost?.();}}},
 };
}
