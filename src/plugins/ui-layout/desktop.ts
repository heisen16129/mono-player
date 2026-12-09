import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';

export function createDesktopActions(ctx: Context) {
  let remote: ReturnType<RemoteContext['remote']['$mount']> | undefined;
  async function call(method: 'hideToTray' | 'exitApp') {
    const pending = remote ??= (ctx as RemoteContext).remote.$mount({ namespace: 'mono.desktop-lyrics-host-service', methods: ['hideToTray', 'exitApp'] });
    try { await (await pending)[method]({}); }
    catch (error) {
      if (remote === pending) { remote = undefined; await (ctx as RemoteContext).remote.$unmount('mono.desktop-lyrics-host-service'); }
      throw error;
    }
  }
  return { hideToTray: () => call('hideToTray'), exitApp: () => call('exitApp') };
}
