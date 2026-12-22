import type {} from '../../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../../remote-client/service';
export interface DesktopAppearance { locked: boolean; scale: number; opacity: number; style: string }
export const defaultDesktopAppearance: DesktopAppearance = { locked: false, scale: 1, opacity: 1, style: 'floating' };
export function normalizeDesktopAppearance(value: Partial<DesktopAppearance>): DesktopAppearance {
  const clamp = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 1;
  return { locked: value.locked === true, scale: clamp(value.scale, .75, 1.5), opacity: clamp(value.opacity, .2, 1), style: typeof value.style === 'string' && /^(?:[a-z][a-z0-9-]{0,63}|plugin:[a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.test(value.style) && value.style.length <= 135 ? value.style : 'floating' };
}
export async function loadDesktopAppearance(ctx: RemoteContext) {
  return normalizeDesktopAppearance(await ctx.remote['mono.settings-host-service'].read<DesktopAppearance>({namespace:'mono.desktop-lyrics'}) ?? {});
}
let pending: Promise<unknown> = Promise.resolve();
export function saveDesktopAppearance(ctx: RemoteContext, value: DesktopAppearance) {
  return updateDesktopAppearance(ctx, () => value, false);
}

export function updateDesktopAppearance(ctx: RemoteContext, select: (current: DesktopAppearance) => Partial<DesktopAppearance>, readCurrent = true) {
  pending = pending.catch(() => {}).then(async () => {
    const patch = select(readCurrent ? await loadDesktopAppearance(ctx) : defaultDesktopAppearance);
    const normalized = normalizeDesktopAppearance(patch);
    const fields = Object.fromEntries(Object.keys(patch).map(key => [key, normalized[key as keyof DesktopAppearance]]));
    if (Object.keys(fields).length) {
      await ctx.remote['mono.settings-host-service'].update({namespace:'mono.desktop-lyrics',patch:fields});
    }
  });
  return pending;
}

export async function subscribeDesktopAppearance(ctx:RemoteContext,listener:(value:DesktopAppearance)=>void){
  let active=true;
  const subscription=await ctx.remote['mono.settings-host-service'].$subscribe('changed',async event=>{
    if((event as {namespace:string}).namespace!=='mono.desktop-lyrics')return;
    const value=await loadDesktopAppearance(ctx);if(active)listener(value);
  });
  void subscription.done.catch(error=>{if(active)console.warn('Desktop appearance subscription failed',error);});
  return ()=>{active=false;void subscription.close().catch(console.warn);};
}
