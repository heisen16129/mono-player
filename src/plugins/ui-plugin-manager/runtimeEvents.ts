import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type {} from './events';
/** One bridge per subscribing plugin scope; no page-owned global listeners. */
export function bindRuntimeEvents(ctx: Context) {
  let active=true, timer:ReturnType<typeof setTimeout>|undefined;
  let close:(()=>Promise<void>)|undefined;
  async function connect() {
    try {
      const remote=await (ctx as RemoteContext).remote.$mount({namespace:'mono.plugin-manager-service',methods:['snapshot'],events:['changed']});
      if(!active)return;
      const subscription=await remote.$subscribe('changed',()=>{if(active)ctx.emit('mono/plugins/runtime-changed');});
      if(!active){await subscription.close();return;}
      close=()=>subscription.close();
      ctx.emit('mono/plugins/runtime-changed');
      await subscription.done;
    } catch(error) {if(active)console.warn('Plugin runtime event connection interrupted',error);}
    finally {
      const stop=close;close=undefined;
      if(stop)await stop().catch(()=>{});
      if(active)timer=setTimeout(()=>{void connect();},1000);
    }
  }
  ctx.effect(()=>{void connect();return ()=>{active=false;clearTimeout(timer);const stop=close;close=undefined;return stop?.();};});
}
