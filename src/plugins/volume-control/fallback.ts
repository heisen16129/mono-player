import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { Context } from '@deepseek-ai/cordis';
import { resolveLocale } from '../ui-language/i18n';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import type { PlaybackOutputDeviceFallback } from '../../../packages/plugin-contracts/src/playback-events';
import type {} from '../notifications';
export function registerOutputFallback(ctx:Context, remote: Pick<RemoteNamespace<never, 'outputDeviceFallback'>, '$subscribe'>){ctx.effect(()=>{let active=true,stop:(()=>void)|undefined;
 void remote.$subscribe('outputDeviceFallback', value=>{if(active)ctx.get('mono.notifications')?.show(resolveLocale(readSetting('locale'))==='en-US'?`Output device disconnected. Switched back to system default: ${(value as PlaybackOutputDeviceFallback).previousDeviceId}`:`输出设备已断开，已回退到系统默认设备：${(value as PlaybackOutputDeviceFallback).previousDeviceId}`,'info');}).then(subscription=>{
   const close=()=>{void subscription.close().catch(()=>{});};
   void subscription.done.catch(error=>{if(active)console.warn('Output fallback subscription failed',error);});
   if(active)stop=close;else close();
 }).catch(error=>{if(active)console.warn('Output fallback subscription failed',error);});return()=>{active=false;stop?.();};});}
