import {Context,type Fiber} from '@deepseek-ai/cordis';
import type {RemoteServiceDescriptor,RemoteCallDelegation,TrackedCall,OperationStatus} from '../../../packages/plugin-contracts/src/remote';

export interface RemoteCallOptions{signal?:AbortSignal;timeoutMs?:number;delegation?:RemoteCallDelegation;operationId?:string;durable?:boolean}
export interface RemoteTransport{
 call(handle:string,method:string,params:unknown,options?:RemoteCallOptions):Promise<unknown>;
 release(handle:string):Promise<void>;
 subscribe?(handle:string,topic:string,listener:(data:unknown)=>void|Promise<void>,options?:RemoteCallOptions):Promise<{close():Promise<void>;done:Promise<void>}>;
 startCall?(handle:string,method:string,params:unknown,options?:RemoteCallOptions):TrackedCall;
 status?(handle:string,operationId:string):Promise<OperationStatus>;
}
const unavailable=()=>Object.assign(new Error('Remote service is unavailable'),{code:'SERVICE_UNAVAILABLE'});
/** The transport authenticates its consumer connection. A proxy captures one
 * native handle and never resolves the logical service name during a call. */
export async function mountRemoteService(context:Context,descriptor:RemoteServiceDescriptor,transport:RemoteTransport){
 const {handle,serviceId}=descriptor,keys=Object.keys(descriptor.methods),topics=new Set(Object.keys(descriptor.events??{}));
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(handle)
  || serviceId.length>128 || !serviceId.split('.').every(part=>/^[a-z0-9][a-z0-9-]*$/.test(part)) || (!keys.length && !topics.size) || keys.length>64
  || keys.some(key=>!/^[a-z][a-zA-Z0-9_-]{0,63}$/.test(key) || ['constructor','prototype','__proto__','then','toJSON'].includes(key)))throw new Error('Invalid native remote descriptor');
 let active=true,released=false;
 const release=async()=>{active=false;if(released)return;released=true;try{await transport.release(handle);}catch{/* Do not replay an uncertain release. Native revocation remains authoritative. */}};
 const service=Object.create(null) as Record<string,(params:unknown,options?:RemoteCallOptions)=>Promise<unknown>>;
 for(const method of keys){service[method]=async(params,options)=>{if(!active)throw unavailable();const reply=await transport.call(handle,method,params,options);if(!active)throw unavailable();return reply;};}
 if(transport.startCall)Object.defineProperty(service,'$start',{value:(method:string,params:unknown,options?:RemoteCallOptions)=>{if(!active || !keys.includes(method))throw unavailable();return transport.startCall!(handle,method,params,options);}});
 if(transport.status)Object.defineProperty(service,'$status',{value:(operationId:string)=>transport.status!(handle,operationId)});
 if(topics.size)Object.defineProperty(service,'$subscribe',{value:async(topic:string,listener:(data:unknown)=>void|Promise<void>,options?:RemoteCallOptions)=>{
  if(!active || !topics.has(topic) || !transport.subscribe)throw unavailable();
  const subscription=await transport.subscribe(handle,topic,data=>{if(active)return listener(data);},options);
  if(!active){await subscription.close();throw unavailable();}return subscription;
 }});
 let fiber:Fiber|undefined;
 try{fiber=context.plugin({apply(ctx){ctx.provide(serviceId,service);ctx.effect(()=>release);}});await fiber;}
 catch(error){await fiber?.dispose().catch(()=>{});await release();throw error;}
 let stopped:Promise<void>|undefined;
 return {stop(){active=false;return stopped??=(async()=>{try{await fiber!.dispose();}finally{await release();}})();}};
}
