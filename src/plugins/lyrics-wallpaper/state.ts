import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
export interface WallpaperState { getSnapshot(): boolean; subscribe(listener: () => void): () => void }
export function createWallpaperState(gateway: GatewayService) {
  let active = true, enabled = false, revision = 0, close: (() => Promise<void>) | undefined;
  const listeners = new Set<() => void>();
  function publish(value: boolean) {
    if (!active || enabled === value) return;
    enabled = value; for (const listener of [...listeners]) listener();
  }
  return {
    service: { getSnapshot: () => enabled, subscribe(listener: () => void) {
      if (!active) throw new Error('Wallpaper state has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    } } satisfies WallpaperState,
    async initialize() {
      const subscription = await gateway.subscribe('mono.wallpaper-host-service', 'wallpaperChanged', value => { revision++; publish(value as boolean); });
      close = () => subscription.close();
      if (!active) { await close(); return; }
      void subscription.done.catch(error => { if (active) console.warn('Wallpaper subscription failed', error); });
      const before = revision, value = await gateway.call<boolean>('mono.wallpaper-host-service', 'readWallpaperMode', {});
      if (active && revision === before) publish(value);
    },
    dispose() { active = false; listeners.clear(); void close?.().catch(() => {}); },
  };
}
