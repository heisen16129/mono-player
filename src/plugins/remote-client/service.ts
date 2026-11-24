import { Context, type Fiber } from '@deepseek-ai/cordis';
import type { RemoteClient } from '../../../packages/plugin-contracts/src/remote-client';
import { createRemoteClient } from './client';
import { connectionTransport } from '../../plugin-host/transports/context';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';

/** Frontend consumer view; Node combines this client with its explicit exporter. */
export type RemoteContext = Omit<Context, 'remote'> & { readonly remote: RemoteClient };

export const name = 'mono.remote-client';
export const inject = ['mono.gateway'];
export function apply(ctx: Context) {
  let active = true;
  const clients = new Map<Fiber, RemoteClient>();
  ctx.provide('mono.remote-client', true);
  ctx.accessor('remote', {
    get(this: Context) {
      if (!active || ![1, 2].includes(this.fiber.state)) throw Error('Remote consumer has stopped');
      connectionTransport(this);
      const existing = clients.get(this.fiber);
      if (existing) return existing;
      const client = createRemoteClient(this.get('mono.gateway') as GatewayService);
      clients.set(this.fiber, client);
      this.effect(() => async () => {
        if (clients.get(this.fiber) === client) clients.delete(this.fiber);
        await client.$close();
      });
      return client;
    },
  });
  ctx.effect(() => async () => {
    active = false;
    await Promise.allSettled([...clients.values()].map(client => client.$close()));
    clients.clear();
  });
}
