import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { Context } from '@deepseek-ai/cordis';
import { resolveLocale } from '../ui-language/i18n';
import type {} from '../playback';
import type {} from '../notifications';
export function registerOutputFallback(ctx:Context){ctx.effect(()=>{let active=true,stop:(()=>void)|undefined;
 void ctx['mono.playback'].on('outputDeviceFallback',event=>{if(active)ctx.get('mono.notifications')?.show(resolveLocale(readSetting('locale'))==='en-US'?`Output device disconnected. Switched back to system default: ${event.previousDeviceId}`:`输出设备已断开，已回退到系统默认设备：${event.previousDeviceId}`,'info');}).then(value=>{if(active)stop=value;else value();}).catch(error=>{if(active)console.warn('Output fallback subscription failed',error);});return()=>{active=false;stop?.();};});}
