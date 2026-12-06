import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/lyrics-popover.css?inline';
import { createPlaybackEvents } from './events';
import { subscribeTrackUpdates } from '../track-info/subscriptions';
import { createPlaybackClock } from './clock';
import { createCurrentPlayback } from './current';
import { createPlaybackErrorReporter } from './errors';
import type {} from '../notifications';
import { listenForDesktopPlayback } from './desktopActions';
import { clearPreparingPlayback } from './preparing';
import { navigateQueue } from './queueNavigation';
import { createPlaybackMode } from './mode';
import type { PlaybackService } from './types';
import { registerPlaybackActions } from './ui';
import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CorePlayback} from '../../../packages/plugin-contracts/src/playback';

export function createPlaybackPlugin(backend:CorePlayback):Plugin<void> {
  return {name:'mono.playback',async apply(ctx:Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 22 }]);
    let active = true;
    const events = createPlaybackEvents(backend);
    const on = events.on;
    ctx.effect(() => () => {
      active = false;
      clearPreparingPlayback();
      events.dispose();
    });
    const run = async <T>(operation:()=>Promise<T>):Promise<T> => {
      if (!active) throw new Error('Core playback service has stopped');
      try {
        const result = await operation();
        if (!active) throw new Error('Core playback service has stopped');
        return result;
      } catch (error) {
        if (!active) throw new Error('Core playback service has stopped');
        throw error;
      }
    };
    // Sliders publish desired state. Keep one in-flight write and the latest
    // pending value rather than filling the native queue with obsolete values.
    const latest = <T>(write:(value:T)=>Promise<void>) => {
      let next:{value:T} | undefined;
      let pending:Promise<void> | undefined;
      return (value:T):Promise<void> => {
        if (!active) return Promise.reject(new Error('Core playback service has stopped'));
        next={value};
        if (!pending) pending=Promise.resolve().then(async()=>{
          try {
            while(next) {const current=next;next=undefined;await run(()=>write(current.value));}
          } finally {next=undefined;pending=undefined;}
        });
        return pending;
      };
    };
    const mode = createPlaybackMode({
      readQueue: () => run(() => backend.readQueue()),
      setPlaybackMode: value => run(() => backend.setPlaybackMode(value)),
      on,
    });
    ctx.effect(() => () => mode.dispose());
    await mode.initialize();
    const current = createCurrentPlayback({ on, readQueue: () => run(() => backend.readQueue()) });
    ctx.effect(() => () => current.dispose());
    await current.initialize();
    const stopPreparing = await on('advanced', () => clearPreparingPlayback());
    ctx.effect(() => stopPreparing);
    subscribeTrackUpdates(ctx, current.patch);
    const clock = createPlaybackClock({ on, readState: () => run(() => backend.readState()) });
    ctx.effect(() => () => clock.dispose());
    await clock.initialize();
    const report = createPlaybackErrorReporter(message => ctx.get('mono.notifications')?.show(message, 'error'));
    const reportError = (error: unknown) => { if (active) report(error); };
    const stopErrors = await on('error', error => {
      if (!active) return;
      clock.setPlaying(false);
      reportError(error);
    });
    ctx.effect(() => stopErrors);
    const queue = async (operation: () => Promise<import('../../../packages/plugin-contracts/src/playback').PlaybackQueueSnapshot>) => {
      const before = current.getRevision();
      const snapshot = await run(operation); mode.receive(snapshot.playbackMode);
      if (before === current.getRevision()) current.receiveQueue(snapshot);
      return snapshot;
    };
    const playQueue = async (operation: () => Promise<import('../../../packages/plugin-contracts/src/playback').PlaybackQueueSnapshot>) => {
      const snapshot = await queue(operation);
      await clock.refresh();
      return snapshot;
    };
    const readPlaybackBar = () => run(() => backend.readPlaybackBar());
    const initializeStartup = async () => {
      const currentRevision = current.getCurrentRevision(), clockRevision = clock.getRevision();
      const snapshot = await readPlaybackBar();
      if (currentRevision === current.getCurrentRevision()) current.receiveCurrent(snapshot.current);
      if (clockRevision === clock.getRevision()) clock.restore(snapshot);
    };
    ctx.provide('mono.playback',{
      initializeStartup,
      mode: mode.controller, current: current.controller, clock: clock.controller, reportError,
      openDesktopWindow:()=>run(()=>backend.openDesktopWindow()),
      closeDesktopWindow:()=>run(()=>backend.closeDesktopWindow()),
      isDesktopWindowVisible:()=>run(()=>backend.isDesktopWindowVisible()),
      setDesktopContent:content=>run(()=>backend.setDesktopContent(content)),
      publishLyrics:update=>run(()=>backend.publishLyrics(update)),
      setDesktopClock:clock=>run(()=>backend.setDesktopClock(clock)),
      readQueue:()=>run(()=>backend.readQueue()),
      takeDesktopAction:()=>run(()=>backend.takeDesktopAction()),
      isPlaying:()=>run(()=>backend.isPlaying()),
      readState:()=>run(()=>backend.readState()),
      readCurrent:()=>run(()=>backend.readCurrent()),
      readPlaybackBar,
      pause:async(fade=false)=>{ await run(()=>backend.pause(fade)); clock.setPlaying(false); },
      stop:async(fade=false)=>{ await run(()=>backend.stop(fade)); clock.stop(); },
      seek:async seconds=>{ await run(()=>backend.seek(seconds)); clock.setPosition(seconds); },
      setVolume:latest<number>(volume=>backend.setVolume(volume)),
      setMuted:latest<boolean>(muted=>backend.setMuted(muted)),
      setSpeed:latest<number>(speed=>backend.setSpeed(speed)),
      insertNext:track=>queue(()=>backend.insertNext(track)),
      append:track=>queue(()=>backend.append(track)),
      remove:source=>queue(()=>backend.remove(source)),
      setPlaybackMode: value => mode.controller.set(value),
      restoreQueue:async options=>{ const before = clock.getRevision(); const snapshot = await queue(()=>backend.restoreQueue(options)); if (before === clock.getRevision()) clock.setPosition(options.currentTime, true); return snapshot; },
      resume:async()=>{ await run(()=>backend.resume()); clock.setPlaying(true); },
      replaceQueue:options=>run(()=>backend.replaceQueue(options)),
      play:options=>run(()=>backend.play(options)),
      startQueue:options=>playQueue(()=>backend.startQueue(options)),
      next:()=>navigateQueue(current.controller.getSnapshot().queue, 1, mode.controller.getSnapshot() ?? undefined, ()=>run(()=>backend.next())),
      previous:()=>navigateQueue(current.controller.getSnapshot().queue, -1, mode.controller.getSnapshot() ?? undefined, ()=>run(()=>backend.previous())),
      changeQuality:options=>playQueue(()=>backend.changeQuality(options)),
      readSession:()=>run(()=>backend.readSession()),
      defaultCacheDir:()=>run(()=>backend.defaultCacheDir()),
      systemTempCacheDir:()=>run(()=>backend.systemTempCacheDir()),
      cacheStatus:()=>run(()=>backend.cacheStatus()),
      clearCache:()=>run(()=>backend.clearCache()),
      on,
    });
    const stopDesktopActions = await listenForDesktopPlayback(ctx['mono.playback'], () => active, reportError);
    ctx.effect(() => stopDesktopActions);
    ctx.inject(['mono.slots', 'mono.playback'], registerPlaybackActions);
  }};
}

declare module '@deepseek-ai/cordis/lib/types/context' {interface Context {'mono.playback':PlaybackService}}
