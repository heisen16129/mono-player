import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CorePlayback} from '../../../packages/plugin-contracts/src/playback';
import type {PlaybackEventMap,PlaybackEventTopic} from '../../../packages/plugin-contracts/src/playback-events';

export function createPlaybackPlugin(backend:CorePlayback):Plugin<void> {
  return {name:'mono.playback',apply(ctx:Context) {
    let active = true;
    const subscriptions=new Set<()=>void>();
    ctx.effect(() => () => {
      active=false;const failures:unknown[]=[];
      for(const stop of [...subscriptions]){try{stop();}catch(error){failures.push(error);}}
      if(failures.length)throw new AggregateError(failures,'Playback event cleanup failed');
    });
    const on=async <K extends PlaybackEventTopic>(topic:K,listener:(value:PlaybackEventMap[K])=>void):Promise<()=>void> => {
      if(!active)throw new Error('Core playback service has stopped');
      let listening=true;
      let unlisten:()=>void;
      try { unlisten=await backend.on(topic,value=>{if(active && listening)listener(value);}); }
      catch(error) {
        if(!active)throw new Error('Core playback service has stopped');
        throw error;
      }
      const stop=()=>{if(!listening)return;listening=false;subscriptions.delete(stop);unlisten();};
      if(!active){stop();throw new Error('Core playback service has stopped');}
      subscriptions.add(stop);return stop;
    };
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
    ctx.provide('mono.playback',{
      openDesktopWindow:()=>run(()=>backend.openDesktopWindow()),
      closeDesktopWindow:()=>run(()=>backend.closeDesktopWindow()),
      isDesktopWindowVisible:()=>run(()=>backend.isDesktopWindowVisible()),
      setDesktopContent:content=>run(()=>backend.setDesktopContent(content)),
      setDesktopClock:clock=>run(()=>backend.setDesktopClock(clock)),
      readQueue:()=>run(()=>backend.readQueue()),
      takeDesktopAction:()=>run(()=>backend.takeDesktopAction()),
      isPlaying:()=>run(()=>backend.isPlaying()),
      readState:()=>run(()=>backend.readState()),
      pause:(fade=false)=>run(()=>backend.pause(fade)),
      stop:(fade=false)=>run(()=>backend.stop(fade)),
      seek:seconds=>run(()=>backend.seek(seconds)),
      setVolume:latest<number>(volume=>backend.setVolume(volume)),
      setMuted:latest<boolean>(muted=>backend.setMuted(muted)),
      setSpeed:latest<number>(speed=>backend.setSpeed(speed)),
      insertNext:track=>run(()=>backend.insertNext(track)),
      append:track=>run(()=>backend.append(track)),
      remove:source=>run(()=>backend.remove(source)),
      setPlaybackMode:mode=>run(()=>backend.setPlaybackMode(mode)),
      restoreQueue:options=>run(()=>backend.restoreQueue(options)),
      resume:()=>run(()=>backend.resume()),
      startQueue:options=>run(()=>backend.startQueue(options)),
      next:()=>run(()=>backend.next()),
      previous:()=>run(()=>backend.previous()),
      changeQuality:options=>run(()=>backend.changeQuality(options)),
      readSession:()=>run(()=>backend.readSession()),
      defaultCacheDir:()=>run(()=>backend.defaultCacheDir()),
      systemTempCacheDir:()=>run(()=>backend.systemTempCacheDir()),
      cacheStatus:()=>run(()=>backend.cacheStatus()),
      clearCache:()=>run(()=>backend.clearCache()),
      on,
    });
  }};
}

declare module '@deepseek-ai/cordis/lib/types/context' {interface Context {'mono.playback':CorePlayback}}
