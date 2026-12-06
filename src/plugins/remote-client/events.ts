import {HostCallError,type PageClient,type RequestOptions} from '../connection/client';

export function createRemoteEvents(client:Pick<PageClient,'request'> & Partial<import('../../../packages/plugin-contracts/src/remote-event-push').RemoteEventTransport>,handle:string,topics:Set<string>,active:()=>boolean){
 const subscriptions=new Set<(notify:boolean)=>Promise<void>>();
 return {
  close(){for(const stop of subscriptions)void stop(false);subscriptions.clear();},
  async subscribe(topic:string,listener:(data:unknown)=>void|Promise<void>,options?:RequestOptions){
   if(!active())throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');
   if(!topics.has(topic))throw new HostCallError('PERMISSION_DENIED','Remote event is not available');
   if(typeof listener!=='function')throw new TypeError('Invalid remote event listener');
   const response=await client.request<{subscriptionId:string;requiresAck?:boolean}>('services.events.subscribe',{handle,topic},options);
   if(!response || typeof response.subscriptionId!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(response.subscriptionId))throw new HostCallError('SERVICE_UNAVAILABLE','Invalid event subscription');
   let releasePush:(()=>void)|undefined,finishPush:(()=>void)|undefined;
   const subscriptionId=response.subscriptionId;let closed=false,closing:Promise<void>|undefined;
   const stop=(notify=true)=>{
    closed=true;releasePush?.();finishPush?.();subscriptions.delete(stop);
    return closing??=notify?client.request<void>('services.events.unsubscribe',{subscriptionId}):Promise.resolve();
   };
   if(!active()){await stop().catch(()=>{});throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');}
   subscriptions.add(stop);
   if(client.receiveRemoteEvents){
    let release:(()=>void)|undefined;
    let resolveDone!:()=>void,rejectDone!:(error:unknown)=>void;
    const done=new Promise<void>((resolve,reject)=>{resolveDone=resolve;rejectDone=reject;});void done.catch(()=>{});
    let sequence=0,delivering=false;
    finishPush=resolveDone;
    const terminate=(error?:unknown)=>{if(error)rejectDone(error);else resolveDone();release?.();void stop().catch(()=>{});};
    try {
      release=await client.receiveRemoteEvents(async frame=>{
        if(closed || frame.subscriptionId!==subscriptionId)return;
        if(frame.type==='mono.remote.event-end'){terminate(frame.error);return;}
        if(!Number.isSafeInteger(frame.sequence) || frame.sequence<1){terminate(Error('Invalid event sequence'));return;}
        if(frame.sequence<=sequence)return;
        if(response.requiresAck===false){
          sequence=frame.sequence;
          try{await listener(frame.data);}catch(error){terminate(error);}
          return;
        }
        if(delivering){terminate(Error('Concurrent event delivery'));return;}
        delivering=true;
        try{await listener(frame.data);if(!closed){sequence=frame.sequence;delivering=false;await client.request('services.events.ack',{subscriptionId,sequence,topic});}}
        catch(error){terminate(error);}finally{delivering=false;}
      },terminate);
      releasePush=release;
      if(closed){release();resolveDone();return {close:()=>stop(),done};}
      await client.request('services.events.activate',{subscriptionId});
    }catch(error){terminate(error);throw error;}
    return {close:async()=>{release?.();await stop();resolveDone();},done};
   }
   await stop().catch(()=>{});
   throw new HostCallError('UNSUPPORTED','Remote event push transport unavailable');

  },
 };
}
