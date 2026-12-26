import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { HostClient } from './types';

export const hostAdapterService = 'mono.host-client';

export function createHostAdapterPlugin(client: HostClient): Plugin<void> {
  return {
    name: 'mono.platform-host-adapter',
    provide: hostAdapterService,
    apply(ctx: Context) {
      ctx.provide(hostAdapterService, client);
    },
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.host-client': HostClient }
}
