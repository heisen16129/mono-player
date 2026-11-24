import type {RemoteEventTransport} from '../../../../packages/plugin-contracts/src/remote-event-push';
import { createPageClient, type RequestOptions } from '../../../plugins/connection/client';
import {hostResponseCode,type HostErrorCode} from '../../../../packages/plugin-contracts/src';
class HostDataError extends Error{constructor(readonly code:HostErrorCode){super('Node host data request failed');}}
export type HostRequest=((method:string,params:unknown,options?:RequestOptions)=>Promise<unknown>) & Partial<RemoteEventTransport>;
export interface NodeCallContext{readonly signal:AbortSignal;readonly operationId?:string;progress(value:{completed:number;total:number}):Promise<void>;request<T=unknown>(method:string,params:Record<string,unknown>):Promise<T>}
export interface NodeHostData { request: HostRequest }
export function ownHostData(request:HostRequest,active:()=>boolean):NodeHostData {
 return {request(method,params,options){
  if(!active())return Promise.reject(new HostDataError('PLUGIN_DISABLED'));
  return request(method,params,options);
 }};
}
export function createHostPort(send:(frame:Record<string,unknown>)=>Promise<void>){
 let active=true,sequence=0;
 const port={onmessage:undefined as undefined|((event:{data:unknown})=>void),onmessageerror:undefined,start(){},close(){},postMessage(frame:Record<string,unknown>){
  if(frame.type==='mono.host.disconnect')return;
  const wire=frame.type==='mono.host.cancel'?{requestId:`cancel_${++sequence}`,method:'services.cancel',params:{requestId:frame.requestId}}:{requestId:frame.requestId,method:frame.method,params:frame.params};
  void Promise.resolve().then(()=>send(wire)).catch(()=>port.onmessage?.({data:{requestId:wire.requestId,code:hostResponseCode('SERVICE_UNAVAILABLE'),message:'Node host transport failed',data:null}}));
 }};
 const client=createPageClient(port as unknown as MessagePort);
 return {
  receiveRemoteEvents:client.receiveRemoteEvents,
  request<T=unknown>(method:string,params:unknown,options?:RequestOptions):Promise<T>{
   if(!active)return Promise.reject(new HostDataError('PLUGIN_DISABLED'));
   return client.request<T>(method,params,options).catch(error=>{if(!active)throw new HostDataError('PLUGIN_DISABLED');throw error;});
  },
  receive(frame:Record<string,unknown>){
   if(frame.type==='mono.remote.event' || frame.type==='mono.remote.event-end'){port.onmessage?.({data:frame});return;}
   if(typeof frame.requestId!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(frame.requestId))throw Error('FRAME');
   port.onmessage?.({data:frame});
  },
  close(){if(!active)return;active=false;client.close();},
 };
}
