import { HOST_API_VERSION,type HostRequest } from '../../../packages/plugin-contracts/src';

export interface PageEventSession {
  dispatch(request:HostRequest):Promise<unknown>;
  watchConfig?(changed:() => void):Promise<() => void>;
  configEventValue?(value:unknown):unknown;
  watchBackground?(changed:() => void):() => void;
  watchAppearance?(changed:() => void):() => void;
  watchLyrics?(changed:() => void):() => void;
  watchTheme?(changed:() => void):() => void;
  watchTrackPage?(changed: () => void):() => void;
}

/** One subscription and one unacknowledged event per topic; changes coalesce. */
export function createPageEvents(session:PageEventSession,send:(value:unknown) => void,failed:() => void) {
  type Topic = 'config.changed' | 'lyrics.background.changed' | 'lyrics.appearance.changed' | 'lyrics.content.changed' | 'page.theme.changed' | 'library.page.changed';
  type Subscription = {topic:Topic;remove?:() => void;dirty:boolean;reading:boolean;awaiting?:number;lastValue?:string};
  const subscriptions = new Map<Topic,Subscription>();
  const active = (subscription: Subscription) => subscriptions.get(subscription.topic) === subscription;
  let sequence = 0, reads = 0;
  const read = (topic: Topic) => session.dispatch({
    apiVersion: HOST_API_VERSION, requestId: 'page-event-' + (++reads),
    method: topic === 'library.page.changed' ? 'library.page.state' : topic === 'config.changed' ? 'config.get' : topic === 'lyrics.background.changed' ? 'lyrics.background.snapshot' : topic === 'page.theme.changed' ? 'page.theme.snapshot' : topic === 'lyrics.content.changed' ? 'lyrics.snapshot' : 'lyrics.appearance.snapshot', params: {},
  }).then(value => topic === 'config.changed' && session.configEventValue ? session.configEventValue(value) : value);
  const stopTopic = (topic:Topic) => { const previous = subscriptions.get(topic); subscriptions.delete(topic); previous?.remove?.(); };
  const stop = () => { for (const topic of subscriptions.keys()) stopTopic(topic); };
  async function flush(subscription:Subscription) {
    if (!active(subscription) || !subscription.dirty || subscription.reading || subscription.awaiting !== undefined) return;
    subscription.dirty = false; subscription.reading = true;
    try {
      const data = await read(subscription.topic);
      if (!active(subscription)) return;
      if (subscription.topic !== 'config.changed') {
        const key = JSON.stringify(data);
        if (key === subscription.lastValue) return;
        subscription.lastValue = key;
      }
      subscription.awaiting = ++sequence;
      send({type:'mono.host.event',apiVersion:HOST_API_VERSION,topic:subscription.topic,sequence,data});
    } catch { if (active(subscription)) { stop(); failed(); } }
    finally { subscription.reading = false; void flush(subscription); }
  }
  return {
    stop,
    acknowledge(value:unknown) {
      if (!value || typeof value !== 'object') return false;
      const input = value as Record<string,unknown>;
      if (input.type !== 'mono.host.event.ack') return false;
      if (Object.keys(input).sort().join(',') !== 'apiVersion,sequence,type' || input.apiVersion !== HOST_API_VERSION
        || !Number.isSafeInteger(input.sequence)) return true;
      for (const subscription of subscriptions.values()) {
        if (subscription.awaiting !== input.sequence) continue;
        subscription.awaiting = undefined;
        void flush(subscription);
        break;
      }
      return true;
    },
    async dispatch(request:HostRequest) {
      if (!request.params || typeof request.params !== 'object' || Array.isArray(request.params)
        || Object.keys(request.params).join(',') !== 'topic') {
        throw {code:'INVALID_ARGUMENT',message:'Invalid event topic'};
      }
      const topic = (request.params as {topic:unknown}).topic;
      if (topic !== 'config.changed' && topic !== 'lyrics.background.changed' && topic !== 'lyrics.appearance.changed' && topic !== 'lyrics.content.changed' && topic !== 'page.theme.changed' && topic !== 'library.page.changed') throw {code:'INVALID_ARGUMENT',message:'Invalid event topic'};
      if (request.method === 'events.unsubscribe') { stopTopic(topic); return null; }
      if (subscriptions.has(topic)) throw {code:'CONFLICT',message:'Already subscribed'};
      const watch = topic === 'library.page.changed' ? session.watchTrackPage : topic === 'config.changed' ? session.watchConfig : topic === 'lyrics.background.changed' ? session.watchBackground : topic === 'page.theme.changed' ? session.watchTheme : topic === 'lyrics.content.changed' ? session.watchLyrics : session.watchAppearance;
      if (!watch) throw {code:'UNSUPPORTED',message:'Events are unavailable'};
      const subscription: Subscription = {topic,dirty:false,reading:true};
      subscriptions.set(topic, subscription);
      try {
        // Register first so changes during the authorized initial read are observed.
        const remove = await watch(() => { subscription.dirty = true; void flush(subscription); });
        if (!active(subscription)) { remove(); throw {code:'PLUGIN_DISABLED',message:'Subscription closed'}; }
        subscription.remove = remove;
        const initial = await read(topic); // Native authorization gates every snapshot.
        if (topic !== 'config.changed') subscription.lastValue = JSON.stringify(initial);
        if (!active(subscription)) throw {code:'PLUGIN_DISABLED',message:'Subscription closed'};
        subscription.reading = false;
        void flush(subscription);
        return initial;
      } catch (error) { if (active(subscription)) stopTopic(topic); throw error; }
    },
  };
}
