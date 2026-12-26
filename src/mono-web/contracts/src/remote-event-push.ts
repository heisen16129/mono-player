/** Session is supplied by the authenticated connection, never by a plugin parameter. */
export type RemoteEventPush =
  | { type:'mono.remote.event'; session:string; subscriptionId:string; sequence:number; data:unknown }
  | { type:'mono.remote.event-end'; session:string; subscriptionId:string; error?:{code:string;message:string} };
export interface RemoteEventReceipt { subscriptionId:string; sequence:number }
export interface RemoteEventActivation { subscriptionId:string }

/** Registration completes before the host activates the subscription. */
export interface RemoteEventTransport {
  receiveRemoteEvents(listener:(frame:RemoteEventPush)=>void|Promise<void>,closed:(error?:unknown)=>void):Promise<()=>void>;
}
