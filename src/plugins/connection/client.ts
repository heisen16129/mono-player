import { MAX_PENDING_PAGE_REQUESTS } from './requestLimits';
import type { RemoteEventTransport, RemoteEventPush } from '../../../packages/plugin-contracts/src/remote-event-push';
import { HOST_API_VERSION, hostErrorFromResponseCode, type HostError, type HostRequest, type HostResponse } from '../../../packages/plugin-contracts/src';
import type { EventAcknowledgement } from '../../../packages/plugin-contracts/src/events';
import { allocatesCapability, lateCapabilityRelease } from './late-capability';

export interface RequestOptions { signal?: AbortSignal; timeoutMs?: number }
export interface PageClient extends Partial<RemoteEventTransport> {
  request<T = unknown>(method: string, params: unknown, options?: RequestOptions): Promise<T>;
  close(): void;
  onClose?(listener: () => void): () => void;
  subscribe(topic:string,listener:(value:unknown) => void|Promise<void>):Promise<{initial:unknown;close():Promise<void>}>;
}
export class HostCallError extends Error {
  constructor(readonly code: HostError['code'], message: string, readonly details?: Record<string, unknown>) { super(message); this.name = 'HostCallError'; }
}
interface Pending { resolve(value: unknown): void; reject(error: unknown): void }

export function timeoutValue(value = 5000): number {
  if (!Number.isFinite(value) || value < 1 || value > 30000) throw new RangeError('Invalid request timeout');
  return value;
}

export function createPageClient(port: MessagePort): PageClient {
  const pending = new Map<string, Pending>();
  const closeListeners = new Set<() => void>();
  const remoteListeners=new Set<{listener:(frame:RemoteEventPush)=>void|Promise<void>;closed:(error?:unknown)=>void}>();
  let sequence = 0;
  let closed = false;
  type PageSubscription = {listener:(value:unknown) => void|Promise<void>;sequence:number;delivering:boolean};
  const subscriptions = new Map<string,PageSubscription>();
  function close(notify: boolean) {
    if (closed) return;
    closed = true;
    for (const listener of [...closeListeners]) { try { listener(); } catch { console.warn('Plugin close listener failed'); } }
    closeListeners.clear();
    subscriptions.clear();
    for(const receiver of remoteListeners)receiver.closed(new Error('Plugin connection is closed'));
    remoteListeners.clear();
    if (notify) {
      try { port.postMessage({type:'mono.host.disconnect',apiVersion:HOST_API_VERSION}); } catch { /* Port is already gone. */ }
    }
    port.close();
    for (const request of pending.values()) request.reject(new Error('Plugin connection is closed'));
    pending.clear();
  }
  port.onmessage = async event => {
    const value = event.data;
    if(value?.type==='mono.remote.event' || value?.type==='mono.remote.event-end'){
      if(typeof value.session!=='string' || typeof value.subscriptionId!=='string'){close(true);return;}
      for(const receiver of [...remoteListeners])void Promise.resolve().then(()=>receiver.listener(value)).catch(error=>{try{receiver.closed(error);}catch{console.warn('Remote event close listener failed');}});
      return;
    }
    if (value?.type === 'mono.host.event') {
      if (Object.keys(value).sort().join(',') !== 'apiVersion,data,sequence,topic,type'
        || value.apiVersion !== HOST_API_VERSION || typeof value.topic !== 'string'
        || !Number.isSafeInteger(value.sequence) || value.sequence < 1) { close(true); return; }
      try {
        if (new TextEncoder().encode(JSON.stringify(value)).byteLength > 32 * 1024) { close(true); return; }
        const current = subscriptions.get(value.topic);
        if (current && current.delivering) { close(true); return; }
        if (current && value.sequence > current.sequence) {
          current.sequence = value.sequence;
          current.delivering = true;
          try { await current.listener(value.data); } catch { console.warn('Plugin event listener failed'); }
          finally { current.delivering = false; }
          if (closed || subscriptions.get(value.topic) !== current) return;
        }
        port.postMessage({type:'mono.host.event.ack',apiVersion:HOST_API_VERSION,sequence:value.sequence} satisfies EventAcknowledgement);
      } catch { close(true); }
      return;
    }
    if (value?.type === 'mono.host.closed' && value.apiVersion === HOST_API_VERSION) { close(false); return; }
    if (!value || typeof value !== 'object' || typeof value.requestId !== 'string') return;
    const request = pending.get(value.requestId);
    if (!request) return;
    const keys = Object.keys(value).sort().join(',');
    if (keys !== 'code,data,message,requestId' || typeof value.message !== 'string') {
      close(true);
    } else if (value.code === 1) {
      request.resolve((value as HostResponse).data);
    } else {
      const code = hostErrorFromResponseCode(value.code);
      if (code) request.reject(new HostCallError(code, value.message, value.data ?? undefined));
      else close(true);
    }
  };
  port.onmessageerror = () => close(true);
  port.start();
  const client:PageClient = {
    async receiveRemoteEvents(listener,onClosed){
      if(closed)throw new Error('Plugin connection is closed');
      const receiver={listener,closed:onClosed};remoteListeners.add(receiver);return ()=>{remoteListeners.delete(receiver);};
    },
    async subscribe(topic,listener) {
      if (closed) throw new Error('Plugin connection is closed');
      if ((!topic || typeof topic !== 'string') || typeof listener !== 'function') throw new TypeError('Invalid event subscription');
      if (subscriptions.has(topic)) throw new HostCallError('CONFLICT','Already subscribed');
      if (subscriptions.size >= 3) throw new HostCallError('CONFLICT','Too many event topics');
      const active = {listener,sequence:0,delivering:false};
      subscriptions.set(topic, active);
      const stop = async () => {
        if (subscriptions.get(topic) !== active) return;
        subscriptions.delete(topic);
        if (!closed) {
          try { await client.request('events.unsubscribe',{topic}); }
          catch (error) { close(true); throw error; }
        }
      };
      try {
        const initial = await client.request('events.subscribe',{topic});
        return {initial,close:stop};
      } catch (error) { await stop().catch(() => {}); throw error; }
    },
    request<T>(method: string, params: unknown, options: RequestOptions = {}): Promise<T> {
      if (closed) return Promise.reject(new Error('Plugin connection is closed'));
      if (options.signal?.aborted) return Promise.reject(new DOMException('Request aborted', 'AbortError'));
      if (!/^[a-z][a-zA-Z0-9.]{0,127}$/.test(method)) return Promise.reject(new TypeError('Invalid host method'));
      if (pending.size >= MAX_PENDING_PAGE_REQUESTS) return Promise.reject(new HostCallError('CONFLICT','Too many pending requests'));
      let timeout: number, wire: HostRequest, requestId: string;
      try {
        timeout = timeoutValue(options.timeoutMs);
        const encoded = JSON.stringify(params);
        if (encoded === undefined) throw new TypeError('Parameters must be JSON');
        const sanitized: unknown = JSON.parse(encoded);
        // Serialize before assigning an ID: a custom toJSON can issue another request.
        requestId = `page-${++sequence}`;
        wire = { apiVersion: HOST_API_VERSION, requestId, method, params: sanitized };
      } catch (error) { return Promise.reject(error); }
      return new Promise<T>((resolve,reject) => {
        let timer: ReturnType<typeof setTimeout>;
        let posted = false;
        const cancel = () => {
          if (!posted || !['services.call','services.resources.prepare','services.resources.read'].includes(method)) return;
          try { port.postMessage({type:'mono.host.cancel',apiVersion:HOST_API_VERSION,requestId}); } catch { /* Connection is gone. */ }
        };
        const cleanup = () => {
          clearTimeout(timer);
          options.signal?.removeEventListener('abort',abort);
          pending.delete(requestId);
        };
        const abandon = (error: Error) => {
          cancel(); cleanup();
          if (posted && allocatesCapability(method)) {
            // Keep the wire slot bounded until the allocation actually replies.
            pending.set(requestId, {
              resolve(value) {
                pending.delete(requestId);
                const release = lateCapabilityRelease(method, value);
                if (!closed && release) void client.request(release.method, release.params).catch(() => {});
              },
              reject() { pending.delete(requestId); },
            });
          }
          reject(error);
        };
        const abort = () => abandon(new DOMException('Request aborted','AbortError'));
        pending.set(requestId, {
          resolve(value) { cleanup(); resolve(value as T); },
          reject(error) { cleanup(); reject(error); },
        });
        options.signal?.addEventListener('abort',abort,{once:true});
        if (options.signal?.aborted) { abort(); return; }
        timer = setTimeout(() => abandon(new DOMException('Request deadline exceeded','TimeoutError')),timeout);
        try { port.postMessage(wire); posted = true; }
        catch { pending.get(requestId)?.reject(new Error('Cannot send plugin request')); }
      });
    },
    onClose(listener) { if (closed) { listener(); return () => {}; } closeListeners.add(listener); return () => { closeListeners.delete(listener); }; },
    close: () => close(true),
  };
  return client;
}
