import { Context, Service } from '@deepseek-ai/cordis';
import type { PageClient, RequestOptions } from './client';
import { connectionTransport } from '../../plugin-host/transports/context';
import { isCleanupRequest, lateCapabilityRelease } from './late-capability';

export type ConnectionService = Pick<PageClient, 'request'> & Partial<import('../../../packages/plugin-contracts/src/remote-event-push').RemoteEventTransport>;

class Connection extends Service implements ConnectionService {
  private state = { active: true };
  constructor(ctx: Context) {
    super(ctx, 'mono.connection');
    ctx.effect(() => () => { this.state.active = false; });
  }
  async receiveRemoteEvents(listener: Parameters<import('../../../packages/plugin-contracts/src/remote-event-push').RemoteEventTransport['receiveRemoteEvents']>[0], closed: (error?: unknown)=>void) {
    const transport=connectionTransport(this.ctx);
    if(!transport.receiveRemoteEvents)throw Error('Remote push transport unavailable');
    return transport.receiveRemoteEvents(listener,closed);
  }
  async request<T = unknown>(method: string, params: unknown, options?: RequestOptions): Promise<T> {
    // Cordis traces this.ctx to the calling plugin. Its host-bound transport
    // supplies the identity; parameters cannot select another activation.
    const ctx = this.ctx;
    const stopped = () => Object.assign(new Error('Connection consumer has stopped'), { code: 'PLUGIN_DISABLED' });
    const available = () => this.state.active && [1, 2].includes(ctx.fiber.state);
    const cleanup = isCleanupRequest(method);
    if (!cleanup && !available()) throw stopped();
    const transport = connectionTransport(ctx);
    const result = await transport.request<T>(method, params, options);
    if (!cleanup && !available()) {
      const release = lateCapabilityRelease(method, result);
      if (release) await transport.request(release.method, release.params).catch(() => {});
      throw stopped();
    }
    return result;
  }
}

export const name = 'mono.connection';
export function apply(ctx: Context) { new Connection(ctx); }

declare module '@deepseek-ai/cordis' {
  interface Context { 'mono.connection': ConnectionService }
}
