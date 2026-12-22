import {type OperationStatus,type TrackedCall,type RemoteServiceDescriptor} from '../../../packages/plugin-contracts/src/remote';
import {HostCallError,type PageClient,type RequestOptions} from '../connection/client';
import {createRemoteEvents} from './events';
import {validateOperationStatus} from './operations';
import type { GatewayCallOptions as RemoteCallOptions } from '../../../packages/plugin-contracts/src/gateway';
export type { GatewayCallOptions as RemoteCallOptions } from '../../../packages/plugin-contracts/src/gateway';
import { createRemoteId } from './id';

export function requestRemoteCall<T>(client: Pick<PageClient, 'request'>, target: { serviceId: string } | { handle: string }, method: string, params: unknown, options?: RemoteCallOptions): Promise<T> {
 if(options?.durable && !options.operationId)throw new HostCallError('INVALID_ARGUMENT','Durable calls require an operation identifier');
 return client.request<T>('services.call',{...target,method,params,...('serviceId' in target && options?.expectedProvider ? {expectedProvider:options.expectedProvider}:{}),...(options?.delegation?{delegation:options.delegation}:{}),...(options?.operationId?{operationId:options.operationId}:{}),...(options?.durable?{durable:true}:{})},options);
}

export async function requestRemoteStatus(client: Pick<PageClient,'request'>, target: { serviceId: string } | { handle: string }, operationId: string, options?: RequestOptions): Promise<OperationStatus> {
 const value=await client.request<OperationStatus>('services.operations.status',{...target,operationId},options);
 return validateOperationStatus(value,operationId);
}

/** Consumer identity and module are derived by the native connection. */
export function createRemoteServices(client:Pick<PageClient,'request'> & Partial<import('../../../packages/plugin-contracts/src/remote-event-push').RemoteEventTransport>){
 return {
  async resolve(serviceId:string,options?:RequestOptions){
   const descriptor=await client.request<RemoteServiceDescriptor>('services.resolve',{serviceId},options);
   if(!descriptor || typeof descriptor.handle!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(descriptor.handle) || descriptor.serviceId!==serviceId || !descriptor.methods || typeof descriptor.methods!=='object')throw new HostCallError('SERVICE_UNAVAILABLE','Invalid remote descriptor');
   const handle=descriptor.handle,methods=new Set(Object.keys(descriptor.methods));
   let active=true,closing:Promise<void>|undefined;
   const events=createRemoteEvents(client,handle,new Set(Object.keys(descriptor.events??{})),()=>active);
   const call=async<T=unknown>(method:string,params:unknown,options?:RemoteCallOptions):Promise<T>=>{
     if(!active)throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');
     if(!methods.has(method))throw new HostCallError('PERMISSION_DENIED','Remote method is not available');
     const result=await requestRemoteCall<T>(client,{handle},method,params,options);
     if(!active)throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');return result;
   };
   const status=(operationId:string)=>requestRemoteStatus(client,{handle},operationId);
   return {
    descriptor,subscribe:events.subscribe,call,status,
    startCall<T=unknown>(method:string,params:unknown,options:RemoteCallOptions={}):TrackedCall<T>{
     const id=options.operationId??createRemoteId(),controller=new AbortController(),signal=options.signal,abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
     const result=call<T>(method,params,{...options,operationId:id,signal:controller.signal}).finally(()=>signal?.removeEventListener('abort',abort));void result.catch(()=>{});
     return {operationId:id,result,cancel:abort,status:()=>status(id)};
    },
    close():Promise<void>{active=false;events.close();return closing??=client.request<void>('services.release',{handle});},
   };
  },
 };
}
