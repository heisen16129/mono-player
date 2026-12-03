import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { PlaybackEventMap, PlaybackEventTopic } from '../../../packages/plugin-contracts/src/playback-events';

interface Channel {
  listeners: Set<(value: unknown) => void>;
  ready: Promise<void>;
  stop?: () => void;
}

// UI consumers share one native subscription per topic and its capability quota.
export function createPlaybackEvents(backend: Pick<CorePlayback, 'on'>) {
  const channels = new Map<PlaybackEventTopic, Channel>();
  let active = true;
  function release(topic: PlaybackEventTopic, channel: Channel) {
    if (channels.get(topic) !== channel) return;
    channels.delete(topic);
    channel.listeners.clear();
    channel.stop?.();
  }
  return {
    async on<K extends PlaybackEventTopic>(topic: K, listener: (value: PlaybackEventMap[K]) => void): Promise<() => void> {
      if (!active) throw new Error('Core playback service has stopped');
      let channel = channels.get(topic);
      if (!channel) {
        channel = { listeners: new Set(), ready: Promise.resolve() };
        const created = channel;
        channels.set(topic, created);
        created.ready = Promise.resolve().then(() => backend.on(topic, value => {
          if (!active || channels.get(topic) !== created) return;
          for (const receive of [...created.listeners]) {
            try { receive(value); }
            catch (error) { console.warn('Playback event listener failed', error); }
          }
        })).then(stop => {
          if (!active || channels.get(topic) !== created) stop();
          else created.stop = stop;
        }).catch(error => { release(topic, created); throw error; });
      }
      const current = channel;
      // Distinct registrations remain independent even for the same callback.
      const receive = (value: unknown) => listener(value as PlaybackEventMap[K]);
      current.listeners.add(receive);
      await current.ready;
      if (!active) throw new Error('Core playback service has stopped');
      return () => {
        current.listeners.delete(receive);
        if (!current.listeners.size) release(topic, current);
      };
    },
    dispose() {
      active = false;
      for (const [topic, channel] of channels) release(topic, channel);
    },
  };
}
