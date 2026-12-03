import type { Context } from '@deepseek-ai/cordis';
import type { PlaybackQueueSnapshot, PlaybackSession } from '../../../packages/plugin-contracts/src/playback';
import type { RemoteContext } from '../remote-client/service';
import { createPlaybackMode } from './mode';
import * as contract from '../../../packages/plugin-contracts/src/playback-remote.json';

// The tray window uses the same mode model without activating a second full player surface.
export async function mountTrayPlayback(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId,
    methods: ['readQueue', 'readSession', 'setPlaybackMode', 'isPlaying', 'pause', 'resume', 'next', 'previous'], events: ['queue'],
  });
  const readQueue = async () => JSON.parse(await remote.readQueue<string>({})) as PlaybackQueueSnapshot;
  const mode = createPlaybackMode({
    readQueue,
    readSession: () => remote.readSession<PlaybackSession | null>({}),
    setPlaybackMode: async playbackMode => { await remote.setPlaybackMode({ playbackMode }); },
    async on(_topic, listener) {
      let active = true, revision = 0;
      const subscription = await remote.$subscribe('queue', async () => {
        const request = ++revision, snapshot = await readQueue();
        if (active && revision === request) listener(snapshot);
      });
      void subscription.done.catch(error => { if (active) console.warn('Playback mode subscription stopped', error); });
      return () => { active = false; void subscription.close().catch(() => {}); };
    },
  });
  ctx.effect(() => () => mode.dispose());
  await mode.initialize();
  return {
    mode: mode.controller,
    controls: {
      async toggle() {
        if (await remote.isPlaying<boolean>({})) await remote.pause({ fade: false });
        else await remote.resume({});
      },
      async previous() { await remote.previous({}); },
      async next() { await remote.next({}); },
    },
  };
}
