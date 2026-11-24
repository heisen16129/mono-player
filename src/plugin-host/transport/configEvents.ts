import { HOST_API_VERSION,type HostRequest } from '../../../packages/plugin-contracts/src';
import type {ConfigChangedEvent} from '../../../packages/plugin-contracts/src/events';

export interface ConfigEventSession {
  dispatch(request:HostRequest):Promise<unknown>;
  watchConfig?(changed:() => void):Promise<() => void>;
}

/** One subscription and one unacknowledged event per page; changes coalesce. */
export function createConfigEvents(session:ConfigEventSession,send:(value:unknown) => void,failed:() => void) {
  let current:{remove?:() => void;dirty:boolean;reading:boolean;awaiting?:number} | undefined;
  let sequence = 0;
  const read = () => session.dispatch({apiVersion:HOST_API_VERSION,requestId:`config-event-${++sequence}`,method:'config.get',params:{}});
  const stop = () => { const previous = current; current = undefined; previous?.remove?.(); };
  async function flush(subscription:NonNullable<typeof current>) {
    if (current !== subscription || !subscription.dirty || subscription.reading || subscription.awaiting !== undefined) return;
    subscription.dirty = false; subscription.reading = true;
    try {
      const data = await read();
      if (current !== subscription) return;
      subscription.awaiting = sequence;
      send({type:'mono.host.event',apiVersion:HOST_API_VERSION,topic:'config.changed',sequence,data:data as ConfigChangedEvent['data']} satisfies ConfigChangedEvent);
    } catch { if (current === subscription) { stop(); failed(); } }
    finally { subscription.reading = false; }
  }
  return {
    stop,
    acknowledge(value:unknown) {
      if (!value || typeof value !== 'object') return false;
      const input = value as Record<string,unknown>;
      if (input.type !== 'mono.host.event.ack') return false;
      if (!current || Object.keys(input).sort().join(',') !== 'apiVersion,sequence,type' || input.apiVersion !== HOST_API_VERSION
        || !Number.isSafeInteger(input.sequence) || input.sequence !== current?.awaiting) return true;
      current.awaiting = undefined;
      void flush(current);
      return true;
    },
    async dispatch(request:HostRequest) {
      if (!request.params || typeof request.params !== 'object' || Array.isArray(request.params)
        || Object.keys(request.params).join(',') !== 'topic'
        || (request.params as {topic:unknown}).topic !== 'config.changed') {
        throw {code:'INVALID_ARGUMENT',message:'Invalid event topic'};
      }
      if (request.method === 'events.unsubscribe') { stop(); return null; }
      if (current) throw {code:'CONFLICT',message:'Already subscribed'};
      if (!session.watchConfig) throw {code:'UNSUPPORTED',message:'Events are unavailable'};
      const subscription = {dirty:false,reading:true,remove:undefined as (() => void) | undefined,awaiting:undefined as number | undefined};
      current = subscription;
      try {
        // Register before reading the snapshot, so a concurrent save is observed.
        const remove = await session.watchConfig(() => { subscription.dirty = true; void flush(subscription); });
        if (current !== subscription) { remove(); throw {code:'PLUGIN_DISABLED',message:'Subscription closed'}; }
        subscription.remove = remove;
        const initial = await read(); // Native authorization gates every snapshot.
        if (current !== subscription) throw {code:'PLUGIN_DISABLED',message:'Subscription closed'};
        subscription.reading = false;
        void flush(subscription);
        return initial;
      } catch (error) { if (current === subscription) stop(); throw error; }
    },
  };
}
