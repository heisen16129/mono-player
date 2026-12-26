import type {Context} from '@deepseek-ai/cordis';
import {createRemoteServices} from './services';
import type {PageClient,RequestOptions} from '../connection/client';
import {mountRemoteService} from './mount';

/** Mount one authenticated page handle as an ordinary Cordis dependency. */
export async function mountPageRemoteService(context:Context,client:PageClient,serviceId:string,options?:RequestOptions){
 const remote=await createRemoteServices(client).resolve(serviceId,options);
 try{return await mountRemoteService(context,remote.descriptor,{
  call:(_handle,method,params,options)=>remote.call(method,params,options),
  release:()=>remote.close(),
  subscribe:(_handle,topic,listener,options)=>remote.subscribe(topic,listener,options),
  startCall:(_handle,method,params,options)=>remote.startCall(method,params,options),
  status:(_handle,operationId)=>remote.status(operationId),
 });}catch(error){await remote.close().catch(()=>{});throw error;}
}
