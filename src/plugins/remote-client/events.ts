import {HostCallError,type PageClient} from '../connection/client';
import {createRemoteId} from './id';

export function createRemoteEvents(client:Pick<PageClient,'request'> & Partial<import('../../../packages/plugin-contracts/src/remote-event-push').RemoteEventTransport>,target:string | {serviceId:string},topics:Set<string> | undefined,active:()=>boolean){
 const address=typeof target==='string'?{handle:target}:target;
 const subscriptions=new Set<(notify:boolean)=>Promise<void>>();
 return {
  async close(notify=false){const pending=[...subscriptions].map(stop=>stop(notify));await Promise.allSettled(pending);},
  async subscribe(topic:string,listener:(data:unknown)=>void|Promise<void>,options?:import('../../../packages/plugin-contracts/src/gateway').GatewaySubscriptionOptions){
   if(!active())throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');
   if(topics && !topics.has(topic))throw new HostCallError('PERMISSION_DENIED','Remote event is not available');
   if(typeof listener!=='function')throw new TypeError('Invalid remote event listener');
   const subscriptionId=createRemoteId();
   const deferActivation=options?.deferActivation===true;
   let ready!:(requiresAck:boolean)=>void;
   const registration=new Promise<boolean>(resolve=>{ready=resolve;});
   let releasePush:(()=>void)|undefined,finishPush:(()=>void)|undefined;
   let registered=false,closed=false,closing:Promise<void>|undefined;
   const stop=(notify=true)=>{
    closed=true;ready(false);releasePush?.();finishPush?.();subscriptions.delete(stop);
    if(!registered)return Promise.resolve();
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
        const requiresAck=await registration;
        if(closed)return;
        if(frame.type==='mono.remote.event-end'){terminate(frame.error);return;}
        if(!Number.isSafeInteger(frame.sequence) || frame.sequence<1){terminate(Error('Invalid event sequence'));return;}
        if(frame.sequence<=sequence)return;
        if(!requiresAck){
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
      if(closed || !active()){release();throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');}
      const response=await client.request<{subscriptionId:string;requiresAck:boolean}>('services.events.subscribe',{...address,topic,subscriptionId,deferActivation,...('serviceId' in address && options?.expectedProvider ? {expectedProvider:options.expectedProvider}:{}),...(options?.bandCount === undefined ? {} : {bandCount:options.bandCount})},options);
      if(response?.subscriptionId!==subscriptionId)throw new HostCallError('SERVICE_UNAVAILABLE','Invalid event subscription');
      registered=true;
      if(closed || !active())throw new HostCallError('PLUGIN_DISABLED','Remote service handle is closed');
      if(typeof response.requiresAck!=='boolean')throw new HostCallError('SERVICE_UNAVAILABLE','Invalid event subscription');
      ready(response.requiresAck);
    }catch(error){terminate(error);throw error;}
    let activation:Promise<void>|undefined;
    return {
      activate:()=>closed
        ? Promise.reject(new HostCallError('PLUGIN_DISABLED','Remote subscription is closed'))
        : deferActivation ? (activation??=client.request<void>('services.events.activate',{subscriptionId},options)
          .catch(error=>{activation=undefined;throw error;})) : Promise.resolve(),
      close:()=>stop(),done,
    };
   }
   await stop().catch(()=>{});
   throw new HostCallError('UNSUPPORTED','Remote event push transport unavailable');

  },
 };
}
