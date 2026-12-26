import type { Context } from '@deepseek-ai/cordis';
import type { PlaybackMode, PlaybackBarSnapshot } from '../../../contracts/src/playback';
import type { PlaybackAdvanced, PlaybackStatusChanged } from '../../../contracts/src/playback-events';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../../mono-host/contracts/src/playback-remote.json';

export async function mountTrayPlayback(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({
    namespace: contract.serviceId,
    methods: ['isPlaying', 'pause', 'resume', 'readPlaybackBar'],
    events: ['advanced', 'playbackStatusChanged'],
  });
  const queue = await (ctx as RemoteContext).remote.$mount({
    namespace: 'mono.playback-queue-host-service', methods: ['setPlaybackMode', 'next', 'previous'],
  });
  return {
    snapshot: () => remote.readPlaybackBar<PlaybackBarSnapshot>({}),
    async subscribeTrack(listener: (event: PlaybackAdvanced) => void) {
      const subscription = await remote.$subscribe('advanced', event => listener(event as PlaybackAdvanced));
      void subscription.done.catch(error => console.warn('Tray track subscription stopped', error));
      return () => subscription.close();
    },
    async subscribePlaybackStatus(listener: (event: PlaybackStatusChanged) => void) {
      const subscription = await remote.$subscribe('playbackStatusChanged', event => listener(event as PlaybackStatusChanged));
      void subscription.done.catch(error => console.warn('Tray playback status subscription stopped', error));
      return () => subscription.close();
    },
    async setPlaybackMode(playbackMode: PlaybackMode) { await queue.setPlaybackMode({ playbackMode }); },
    async toggle() {
      if (await remote.isPlaying<boolean>({})) await remote.pause({});
      else await remote.resume({});
    },
    async previous() { await queue.previous({}); },
    async next() { await queue.next({}); },
  };
}
