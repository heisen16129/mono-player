import { Context } from '@deepseek-ai/cordis';
import { isDesktopCarrier } from '../environment';
import { createHostAdapterPlugin, hostAdapterService } from './adapter-plugin';
import type { HostClient } from './types';

let hostClient!: HostClient;
let initialization: Promise<HostClient> | undefined;
const platformContext = new Context();

/** Start the platform adapter plugin before loading application modules. */
export function initializeHostClient(): Promise<HostClient> {
  if (hostClient) return Promise.resolve(hostClient);
  if (initialization) return initialization;

  initialization = (async () => {
    const client = isDesktopCarrier()
      ? (await import('../../../../mono-desktop/client/host')).createDesktopHostClient()
      : (await import('./web')).createWebHostClient();
    const fiber = platformContext.plugin(createHostAdapterPlugin(client));
    await fiber;
    hostClient = platformContext.get(hostAdapterService) as HostClient;
    return hostClient;
  })().catch(error => {
    initialization = undefined;
    throw error;
  });

  return initialization;
}

/** Available after initializeHostClient() completes in the bootstrap entry. */
export { hostClient };
export type { HostClient } from './types';
