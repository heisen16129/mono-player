import monoClientPackage from './package.json';
import { clientInject } from '../../../contracts/src/client-dependencies.mjs';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { PlaybackEventMap, PlaybackEventTopic } from '../../../contracts/src/playback-events';
import type { PlaybackQueueSnapshot } from '../../../contracts/src/playback';
import * as contract from '../../../../mono-host/contracts/src/playback-remote.json';
import * as outputContract from '../../../../mono-host/contracts/src/audio-output-remote.json';
import * as queueContract from '../../../../mono-host/contracts/src/playback-queue-remote.json';
import { hostClient } from '../../platform/host';
import * as windowContract from '../../../../mono-desktop/src/plugins/window/remote.json';
import * as desktopContract from '../../../../mono-host/contracts/src/desktop-remote.json';
import { createPlaybackPlugin } from './index';
import { createSpectrumSubscription } from './spectrumSubscription';

// Import only the UI adapter's methods; backend additions do not widen its permissions.
const methods = ["readCurrent", "readPlaybackBar", "isPlaying", "readState", "readBehavior", "updateBehavior", "pause", "stop", "seek", "setSpeed", "resume", "play", "playTrackById", "changeQuality", "readSession"] as const satisfies readonly (keyof typeof contract.methods)[];
const events = [
  'state', 'spectrum', 'advanced', 'ended', 'error', 'coverChanged',
  'behaviorChanged',
] as const satisfies readonly (keyof typeof contract.events)[];

export function createRemotePlaybackPlugin(): Plugin<void> {
  return {
    name: 'mono.playback',
    inject: clientInject(monoClientPackage),
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods, events });
      const queue = await (ctx as RemoteContext).remote.$mount({
        namespace: queueContract.serviceId,
        methods: ['readQueue', 'insertNext', 'append', 'remove', 'restoreQueue', 'replaceQueue'],
        events: ['queue'],
      });
      const mountOutput = () => (ctx as RemoteContext).remote.$mount({
        namespace: outputContract.serviceId, methods: ['setVolume', 'setMuted'],
      });
      let output: ReturnType<typeof mountOutput> | undefined;
      function outputService() {
        return output ??= mountOutput().catch(error => { output = undefined; throw error; });
      }
      const readQueue = () => queue.readQueue<PlaybackQueueSnapshot>({});
      const mountDesktopWindow = () => (ctx as RemoteContext).remote.$mount({
        namespace: windowContract.serviceId,
        methods: ['openWindow', 'closeWindow', 'windowVisible'],
        events: ['desktopLyricsClosed', 'desktopLyricsVisibilityChanged'],
      });
      let desktopWindow: ReturnType<typeof mountDesktopWindow> | undefined;
      function desktopWindowService() {
        return desktopWindow ??= mountDesktopWindow().catch(error => { desktopWindow = undefined; throw error; });
      }
      const mountPresentation = () => (ctx as RemoteContext).remote.$mount({
        namespace: desktopContract.serviceId,
        methods: ['setDesktopContent', 'publishLyrics', 'setDesktopClock'],
      });
      let presentation: ReturnType<typeof mountPresentation> | undefined;
      function presentationService() {
        return presentation ??= mountPresentation().catch(error => { presentation = undefined; throw error; });
      }
      const on = async <K extends PlaybackEventTopic>(topic: K, listener: (value: PlaybackEventMap[K]) => void): Promise<() => void> => {
        let active = true, revision = 0;
        if (!hostClient.capabilities.nativeWindows && (topic === 'desktopLyricsClosed' || topic === 'desktopLyricsVisibilityChanged')) return () => {};
        if (topic === 'lyricsChanged') throw new Error('Lyrics updates are received by the desktop lyrics window');
        const receive = async (value: unknown) => {
          const current=++revision;
          const snapshot = topic === 'queue' ? await readQueue() : value;
          if (active && current===revision) listener(snapshot as PlaybackEventMap[K]);
        };
        const subscription = topic === 'queue'
          ? await queue.$subscribe(topic, receive)
          : topic === 'desktopLyricsClosed' || topic === 'desktopLyricsVisibilityChanged'
            ? await (await desktopWindowService()).$subscribe(topic, receive)
            : await remote.$subscribe(topic, receive);
        void subscription.done.catch(error => { if (active) console.warn('Playback event subscription failed', error); });
        return () => { active = false; void subscription.close().catch(() => {}); };
      };
      await ctx.plugin(createPlaybackPlugin({
        openDesktopWindow: async () => { await (await desktopWindowService()).openWindow({}); },
        closeDesktopWindow: async () => { await (await desktopWindowService()).closeWindow({}); },
        isDesktopWindowVisible: async () => hostClient.capabilities.nativeWindows && await (await desktopWindowService()).windowVisible<boolean>({}),
        on,
        setDesktopContent: async content => (await presentationService()).setDesktopContent(content),
        publishLyrics: async update => { await (await presentationService()).publishLyrics(update); },
        setDesktopClock: async clock => { await (await presentationService()).setDesktopClock(clock); },
        readQueue, isPlaying: () => remote.isPlaying({}),
        readState:()=>remote.readState({}),
        readCurrent:()=>remote.readCurrent({}),
        readPlaybackBar:()=>remote.readPlaybackBar({}),
        setMuted:async muted=>{await (await outputService()).setMuted({muted});},
        pause: async () => { await remote.pause({}); },
        stop: async (fade = false) => { await remote.stop({ fade }); },
        seek: async seconds => { await remote.seek({ seconds }); },
        setVolume: async volume => { await (await outputService()).setVolume({ volume }); },
        setSpeed: async speed => { await remote.setSpeed({ speed }); },
        insertNext: track => queue.insertNext({ track }), append: track => queue.append({ track }),
        remove: source => queue.remove({ source }),
        restoreQueue: options => queue.restoreQueue(options),
        resume: async () => { await remote.resume({}, { timeoutMs: 30000 }); },
        replaceQueue: async options => { await queue.replaceQueue(options); },
        play: async options => { await remote.play(options, { timeoutMs: 30000 }); },
        playTrackById: async trackId => { await remote.playTrackById({ trackId }, { timeoutMs: 30000 }); },
        changeQuality: options => remote.changeQuality(options, { timeoutMs: 30000 }),
        readSession: () => remote.readSession({}),
      }, remote, createSpectrumSubscription(remote)));
    },
  };
}
