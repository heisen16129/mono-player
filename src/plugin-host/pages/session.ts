import type { RemoteEventPush } from '../../../packages/plugin-contracts/src/remote-event-push';
import type { HostRequest } from '../../../packages/plugin-contracts/src';

export interface PageActivation {
  pluginId: string;
  instanceId: string;
  packageRevision: string;
  moduleId: string;
  title: string;
  url: string;
  frameUrl: string;
}

export interface PageHost {
  start(pluginId: string): Promise<PageActivation>;
  ready(pluginId: string, instanceId: string): Promise<void>;
  stop(pluginId: string, instanceId: string): Promise<void>;
  stopped(pluginId: string, instanceId: string): Promise<void>;
  request(activation: PageActivation, request: HostRequest, isLive?: () => boolean): Promise<unknown>;
  cancel?(activation:PageActivation,requestId:string):Promise<void>;
  listenRemoteEvents?(activation:PageActivation,listener:(frame:RemoteEventPush)=>void):Promise<()=>void>;
  listenConfig?(pluginId:string,changed:() => void):Promise<() => void>;
  configEventValue?(activation:PageActivation,value:unknown):unknown;
}

/** One native authorization per mounted page; a closed session cannot restart. */
export function createPageSession(pluginId: string, host: PageHost) {
  let activation: PageActivation | undefined;
  let closed = false;
  let starting: Promise<PageActivation | undefined> | undefined;
  let stopping: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const disabled = () => ({code:'PLUGIN_DISABLED',message:'Plugin page has stopped'});
  const release = async (current: PageActivation) => {
    try { await host.stop(current.pluginId,current.instanceId); }
    catch (error) {
      if ((error as {code?:unknown})?.code === 'PLUGIN_DISABLED') return;
      throw error;
    }
    await host.stopped(current.pluginId,current.instanceId);
  };
  const start = () => {
    if (closed) return Promise.reject(disabled());
    return starting ??= host.start(pluginId).then(async current => {
      activation = current;
      if (closed) { await release(current); return undefined; }
      return current;
    });
  };
  const close = () => {
    if (stopping) return stopping;
    closed = true;
    const cleanups = [...listeners];
    listeners.clear();
    const current = activation, pending = starting;
    // The pending start owns cleanup if authorization arrives after closure.
    stopping = Promise.resolve().then(async () => {
      const failures: unknown[] = [];
      for (const dispose of cleanups) {
        try { dispose(); } catch (error) { failures.push(error); }
      }
      try {
        if (current) await release(current);
        else if (pending) {
          try { await pending; }
          catch (error) { if (activation) throw error; }
        }
      } catch (error) { failures.push(error); }
      if (failures.length === 1) throw failures[0];
      if (failures.length > 1) throw new AggregateError(failures, 'Plugin page cleanup failed');
    });
    return stopping;
  };
  return {
    start, close,
    async cancel(requestId:string) {
      if (closed || !activation) throw disabled();
      await host.cancel?.(activation,requestId);
    },
    isCurrent: () => !closed && !!activation,
    async watchRemoteEvents(listener:(frame:RemoteEventPush)=>void) {
      if (closed || !activation) throw disabled();
      if (!host.listenRemoteEvents) throw {code:'UNSUPPORTED',message:'Remote events are unavailable'};
      const current=activation;
      const remove=await host.listenRemoteEvents(current,frame=>{if(!closed && frame.session===current.instanceId)listener(frame);});
      if(closed){remove();throw disabled();}
      const dispose=()=>{listeners.delete(dispose);remove();};listeners.add(dispose);return dispose;
    },
    configEventValue(value:unknown) {
      return !closed && activation && host.configEventValue ? host.configEventValue(activation,value) : value;
    },
    async watchConfig(changed:() => void) {
      if (closed || !activation) throw disabled();
      if (!host.listenConfig) throw {code:'UNSUPPORTED',message:'Configuration events are unavailable'};
      let watching = true;
      const remove = await host.listenConfig(activation.pluginId,() => { if (!closed && watching) changed(); });
      if (closed) { remove(); throw disabled(); }
      const dispose = () => {
        if (!watching) return;
        watching = false; listeners.delete(dispose); remove();
      };
      listeners.add(dispose);
      return dispose;
    },
    async ready() {
      if (closed || !activation) throw disabled();
      await host.ready(activation.pluginId,activation.instanceId);
      if (closed) throw disabled();
    },
    async dispatch(request: HostRequest) {
      if (closed || !activation) throw disabled();
      const current = activation;
      const result = await host.request(current, request, () => !closed && activation === current);
      if (closed) throw disabled();
      return result;
    },
  };
}
