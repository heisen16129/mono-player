import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { PlaybackEventMap, PlaybackEventTopic } from '../../../packages/plugin-contracts/src/playback-events';
import type { PlaybackQueueSnapshot } from '../../../packages/plugin-contracts/src/playback';
import * as contract from '../../../packages/plugin-contracts/src/playback-remote.json';
import { createPlaybackPlugin } from './index';
import { decodeAudioFrame } from './audioFrameCodec';

// Import only the UI adapter's methods; backend additions do not widen its permissions.
const methods = ["readCurrent", "readQueue", "setDesktopContent", "setDesktopClock", "takeDesktopAction", "isPlaying", "readState", "setMuted", "pause", "stop", "seek", "setVolume", "setSpeed", "insertNext", "append", "remove", "setPlaybackMode", "restoreQueue", "resume", "startQueue", "next", "previous", "changeQuality", "readSession", "defaultCacheDir", "systemTempCacheDir", "cacheStatus", "clearCache"] as const satisfies readonly (keyof typeof contract.methods)[];

export function createRemotePlaybackPlugin(): Plugin<void> {
  return {
    name: 'mono.playback',
    inject: ['mono.remote-client'],
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods, events: Object.keys(contract.events) });
      let desktop: ReturnType<RemoteContext['remote']['$mount']> | undefined;
      async function desktopCall<T>(method: 'openWindow' | 'closeWindow' | 'windowVisible'): Promise<T> {
        const pending = desktop ??= (ctx as RemoteContext).remote.$mount({ namespace: 'mono.desktop-access', methods: ['openWindow', 'closeWindow', 'windowVisible'] });
        try { return await (await pending)[method]<T>({}); }
        catch (error) { if (desktop === pending) { desktop = undefined; await (ctx as RemoteContext).remote.$unmount('mono.desktop-access'); } throw error; }
      }
      const on = async <K extends PlaybackEventTopic>(topic: K, listener: (value: PlaybackEventMap[K]) => void): Promise<() => void> => {
        let active = true, revision = 0;
        const subscription = await remote.$subscribe(topic as keyof typeof contract.events, async value => {
          const current=++revision;
          const snapshot = topic === 'queue' ? JSON.parse(await remote.readQueue<string>({})) as PlaybackQueueSnapshot : topic === 'audioFrame' ? decodeAudioFrame(value) : value;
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
        setDesktopClock: async clock => { await remote.setDesktopClock(clock); },
        takeDesktopAction: () => remote.takeDesktopAction({}),
        readQueue: async () => JSON.parse(await remote.readQueue<string>({})) as PlaybackQueueSnapshot, isPlaying: () => remote.isPlaying({}),
        readState:()=>remote.readState({}),
        readCurrent:()=>remote.readCurrent({}),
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
        startQueue: options => remote.startQueue(options, { timeoutMs: 30000 }),
        next: () => remote.next({}, { timeoutMs: 30000 }), previous: () => remote.previous({}, { timeoutMs: 30000 }),
        changeQuality: options => remote.changeQuality(options, { timeoutMs: 30000 }),
        readSession: () => remote.readSession({}),
        defaultCacheDir: () => remote.defaultCacheDir({}), systemTempCacheDir: () => remote.systemTempCacheDir({}),
        cacheStatus: () => remote.cacheStatus({}), clearCache: () => remote.clearCache({}),
      }));
    },
  };
}
