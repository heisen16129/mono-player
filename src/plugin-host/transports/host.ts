import { hostClient } from '../../platform/host';
import type { RemoteEventPush } from '../../../packages/plugin-contracts/src/remote-event-push';
import type { HostRequest } from '../../../packages/plugin-contracts/src';
import { timeoutValue, type RequestOptions } from '../../plugins/connection/client';
import type { ConnectionTransport } from './context';
import { lateCapabilityRelease } from '../../plugins/connection/late-capability';

export interface HostConnectionBridge {
  session?: string;
  watchOwnConfig?(changed: () => void): Promise<() => void>;
  request(request: HostRequest): Promise<unknown>;
  cancel?(requestId: string): Promise<void>;
}

/** The runtime binds both callbacks to one authenticated host activation. */
export function createHostConnection(bridge: HostConnectionBridge, nextId: () => string): ConnectionTransport & { close(): void } {
  let active = true;
  const eventStops = new Set<() => void>();
  const receivers=new Set<{listener:(frame:RemoteEventPush)=>void|Promise<void>;closed:(error?:unknown)=>void}>();
  let listening:Promise<()=>void>|undefined;
  const pending = new Set<() => void>();
  const stopped = () => Object.assign(new Error('Gateway consumer has stopped'), { code: 'PLUGIN_DISABLED' });
  const releaseLate = (method: string, value: unknown) => {
    const release = lateCapabilityRelease(method, value);
    if (release) {
      // Release only a capability returned by our own authenticated request.
      try { void bridge.request({ apiVersion: 2, requestId: nextId(), ...release }).catch(() => {}); }
      catch { /* The native connection may already be revoked. */ }
    }
  };
  return {
    async watchOwnConfig(changed) {
      if (!active) throw stopped();
      if (!bridge.watchOwnConfig) throw Object.assign(new Error('Configuration events unavailable'), { code: 'UNSUPPORTED' });
      let watching = true;
      const stop = await bridge.watchOwnConfig(() => { if (active && watching) changed(); });
      if (!active) { stop(); throw stopped(); }
      const release = () => { if (watching) { watching = false; eventStops.delete(release); stop(); } };
      eventStops.add(release);
      return release;
    },
    async receiveRemoteEvents(listener, closed) {
      if (!bridge.session || !active) throw Error('Push connection unavailable');
      const receiver={listener,closed};receivers.add(receiver);
      listening??=hostClient.listenRemoteEvents(bridge.session,event=>{
        if(!active || event.session!==bridge.session)return;
        for(const target of [...receivers])void Promise.resolve(target.listener(event)).catch(target.closed);
      }).catch(error=>{listening=undefined;throw error;});
      try {await listening;}catch(error){receivers.delete(receiver);throw error;}
      if(!active){receivers.delete(receiver);throw Error('Push connection closed');}
      const release=()=>{eventStops.delete(release);receivers.delete(receiver);};eventStops.add(release);return release;
    },
    async request<T>(method: string, params: unknown, options: RequestOptions = {}): Promise<T> {
      if (!active) throw stopped();
      if (options.signal?.aborted) throw new DOMException('Request aborted', 'AbortError');
      if (!bridge.cancel && (options.signal || options.timeoutMs !== undefined)) {
        throw Object.assign(new Error('Host gateway cancellation adapter is unavailable'), { code: 'UNSUPPORTED' });
      }
      const timeout = timeoutValue(options.timeoutMs), requestId = nextId();
      return new Promise<T>((resolve, reject) => {
        let settled = false, sent = false;
        const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); pending.delete(stop); };
        const cancel = (error: Error) => {
          if (settled) return;
          settled = true; cleanup();
          if (sent) {
            try { void bridge.cancel?.(requestId).catch(() => {}); }
            catch { /* Local cancellation must still settle the request. */ }
          }
          reject(error);
        };
        const abort = () => cancel(new DOMException('Request aborted', 'AbortError'));
        const stop = () => cancel(stopped());
        const timer = setTimeout(() => cancel(new DOMException('Request deadline exceeded', 'TimeoutError')), timeout);
        pending.add(stop);
        options.signal?.addEventListener('abort', abort, { once: true });
        // A bridge may throw synchronously; preserve the same cleanup path.
        Promise.resolve().then(() => {
          if (settled) return;
          sent = true;
          return bridge.request({ apiVersion: 2, requestId, method, params });
        }).then(value => {
          if (settled) { releaseLate(method, value); return; }
          settled = true; cleanup(); resolve(value as T);
        }, error => {
          if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            cancel(error);
          } else if (!settled) { settled = true; cleanup(); reject(error); }
        });
      });
    },
    close() {
      if (!active) return; active=false;
      for(const receiver of [...receivers]){try{receiver.closed(stopped());}catch{console.warn('Remote event close listener failed');}}
      for(const stop of [...eventStops])stop();
      void listening?.then(stop=>stop()).catch(()=>{});
      for(const stop of [...pending])stop();
    },
  };
}
