import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { PlaybackEventMap, PlaybackEventTopic } from '../../../packages/plugin-contracts/src/playback-events';
import type { PlaybackQueueSnapshot } from '../../../packages/plugin-contracts/src/playback';
import * as contract from '../../../packages/plugin-contracts/src/playback-remote.json';
import { createPlaybackPlugin } from './index';
import { decodeAudioFrame } from './audioFrameCodec';

// Import only the UI adapter's methods; backend additions do not widen its permissions.
const methods = ["readCurrent", "readPlaybackBar", "readQueue", "setDesktopContent", "publishLyrics", "setDesktopClock", "takeDesktopAction", "isPlaying", "readState", "setMuted", "pause", "stop", "seek", "setVolume", "setSpeed", "insertNext", "append", "remove", "setPlaybackMode", "restoreQueue", "resume", "replaceQueue", "play", "startQueue", "next", "previous", "changeQuality", "readSession", "defaultCacheDir", "systemTempCacheDir", "cacheStatus", "clearCache"] as const satisfies readonly (keyof typeof contract.methods)[];
const events = [
  'state', 'audioFrame', 'advanced', 'ended', 'queue', 'error', 'coverChanged',
  'cacheChanged', 'outputDeviceFallback', 'desktopAction', 'desktopLyricsClosed',
] as const satisfies readonly (keyof typeof contract.events)[];

export function createRemotePlaybackPlugin(): Plugin<void> {
  return {
    name: 'mono.playback',
    inject: ['mono.remote-client'],
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods, events });
      const readQueue = () => remote.readQueue<PlaybackQueueSnapshot>({});
      let desktop: ReturnType<RemoteContext['remote']['$mount']> | undefined;
      async function desktopCall<T>(method: 'openWindow' | 'closeWindow' | 'windowVisible'): Promise<T> {
        const pending = desktop ??= (ctx as RemoteContext).remote.$mount({ namespace: 'mono.desktop-access', methods: ['openWindow', 'closeWindow', 'windowVisible'] });
        try { return await (await pending)[method]<T>({}); }
        catch (error) { if (desktop === pending) { desktop = undefined; await (ctx as RemoteContext).remote.$unmount('mono.desktop-access'); } throw error; }
      }
      const on = async <K extends PlaybackEventTopic>(topic: K, listener: (value: PlaybackEventMap[K]) => void): Promise<() => void> => {
        let active = true, revision = 0;
        if (topic === 'lyricsChanged') throw new Error('Lyrics updates are received by the desktop lyrics window');
        const subscription = await remote.$subscribe(topic, async value => {
          const current=++revision;
          const snapshot = topic === 'queue' ? await readQueue() : topic === 'audioFrame' ? decodeAudioFrame(value) : value;
          if (active && current===revision) listener(snapshot as PlaybackEventMap[K]);
        });
        void subscription.done.catch(error => { if (active) console.warn('Playback event subscription failed', error); });
        return () => { active = false; void subscription.close().catch(() => {}); };
      };
      await ctx.plugin(createPlaybackPlugin({
        openDesktopWindow: () => desktopCall<void>('openWindow'),
        closeDesktopWindow: () => desktopCall<void>('closeWindow'),
        isDesktopWindowVisible: () => desktopCall<boolean>('windowVisible'),
        on,
        setDesktopContent: content => remote.setDesktopContent(content),
        publishLyrics: async update => { await remote.publishLyrics(update); },
        setDesktopClock: async clock => { await remote.setDesktopClock(clock); },
        takeDesktopAction: () => remote.takeDesktopAction({}),
        readQueue, isPlaying: () => remote.isPlaying({}),
        readState:()=>remote.readState({}),
        readCurrent:()=>remote.readCurrent({}),
        readPlaybackBar:()=>remote.readPlaybackBar({}),
        setMuted:async muted=>{await remote.setMuted({muted});},
        pause: async (fade = false) => { await remote.pause({ fade }); },
        stop: async (fade = false) => { await remote.stop({ fade }); },
        seek: async seconds => { await remote.seek({ seconds }); },
        setVolume: async volume => { await remote.setVolume({ volume }); },
        setSpeed: async speed => { await remote.setSpeed({ speed }); },
        insertNext: track => remote.insertNext({ track }), append: track => remote.append({ track }),
        remove: source => remote.remove({ source }),
        setPlaybackMode: async playbackMode => { await remote.setPlaybackMode({ playbackMode }); },
        restoreQueue: options => remote.restoreQueue(options),
        resume: async () => { await remote.resume({}, { timeoutMs: 30000 }); },
        replaceQueue: async options => { await remote.replaceQueue(options); },
        play: async options => { await remote.play(options, { timeoutMs: 30000 }); },
        startQueue: options => remote.startQueue(options, { timeoutMs: 30000 }),
        next: async () => { await remote.next({}, { timeoutMs: 30000 }); },
        previous: async () => { await remote.previous({}, { timeoutMs: 30000 }); },
        changeQuality: options => remote.changeQuality(options, { timeoutMs: 30000 }),
        readSession: () => remote.readSession({}),
        defaultCacheDir: () => remote.defaultCacheDir({}), systemTempCacheDir: () => remote.systemTempCacheDir({}),
        cacheStatus: () => remote.cacheStatus({}), clearCache: () => remote.clearCache({}),
      }));
    },
  };
}
