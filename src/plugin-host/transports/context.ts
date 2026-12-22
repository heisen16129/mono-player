import { Context } from '@deepseek-ai/cordis';
import type { PageClient } from '../../plugins/connection/client';

const transportKey = Symbol('mono.connection.transport');
export type ConnectionTransport = Pick<PageClient, 'request'> & Partial<import('../../../packages/plugin-contracts/src/remote-event-push').RemoteEventTransport> & {
  watchOwnConfig?(changed: () => void): Promise<() => void>;
};

/** Only the runtime supplies a transport bound to an authenticated activation. */
export function bindConnectionTransport(ctx: Context, transport: ConnectionTransport): Context {
  return ctx.extend({ [transportKey]: transport });
}

export function connectionTransport(ctx: Context): ConnectionTransport {
  const transport = (ctx as Context & { [transportKey]?: ConnectionTransport })[transportKey];
  if (!transport) throw new Error('Authenticated connection unavailable');
  return transport;
}
