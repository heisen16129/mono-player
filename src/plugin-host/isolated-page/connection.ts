import { createPageClient, type PageClient } from '../../plugins/connection/client';
import { createPageGateway } from '../../plugins/remote-client/pageGateway';
import { createRemoteClient } from '../../plugins/remote-client/client';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import type { RemoteClient } from '../../../packages/plugin-contracts/src/remote-client';

export interface ConnectedPageClient extends PageClient { gateway: GatewayService; remote: RemoteClient }

/** The parent handshake supplies the authenticated port; no identities in params. */
export function createConnectedPageClient(port: MessagePort): ConnectedPageClient {
  const client = createPageClient(port), gateway = createPageGateway(client), remote = createRemoteClient(gateway);
  client.onClose?.(() => { void remote.$close(); });
  return Object.assign(client, { gateway, remote });
}
