import {type OperationStatus,type TrackedCall,type RemoteServiceDescriptor,type RemoteCallDelegation} from '../../../packages/plugin-contracts/src/remote';
import {HostCallError,type PageClient,type RequestOptions} from '../connection/client';
import {createRemoteEvents} from './events';
import {validateOperationStatus} from './operations';
export interface RemoteCallOptions extends RequestOptions{delegation?:RemoteCallDelegation;operationId?:string;durable?:boolean}
function operationId(){const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]!&15)|64;bytes[8]=(bytes[8]!&63)|128;const hex=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;}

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
     if(options?.durable && !options.operationId)throw new HostCallError('INVALID_ARGUMENT','Durable calls require an operation identifier');
     const result=await client.request<T>('services.call',{handle,method,params,...(options?.delegation?{delegation:options.delegation}:{}),...(options?.operationId?{operationId:options.operationId}:{}),...(options?.durable?{durable:true}:{})},options);
     if(!active)throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');return result;
   };
   const status=async(operationId:string):Promise<OperationStatus>=>{
    const value=await client.request<OperationStatus>('services.operations.status',{handle,operationId});
    return validateOperationStatus(value,operationId);
   };
   return {
    descriptor,subscribe:events.subscribe,call,status,
    startCall<T=unknown>(method:string,params:unknown,options:RemoteCallOptions={}):TrackedCall<T>{
     const id=options.operationId??operationId(),controller=new AbortController(),signal=options.signal,abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
     const result=call<T>(method,params,{...options,operationId:id,signal:controller.signal}).finally(()=>signal?.removeEventListener('abort',abort));void result.catch(()=>{});
     return {operationId:id,result,cancel:abort,status:()=>status(id)};
    },
    close():Promise<void>{active=false;events.close();return closing??=client.request<void>('services.release',{handle});},
   };
  },
 };
}
