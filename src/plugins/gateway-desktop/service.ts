import { Context, Service } from '@deepseek-ai/cordis';
import { createRemoteServices, type RemoteCallOptions } from '../remote-client/services';
import type { RequestOptions } from '../connection/client';
import type { ConnectionService } from '../connection/service';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
export type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';

type Remote = Awaited<ReturnType<ReturnType<typeof createRemoteServices>['resolve']>>;

class Gateway extends Service implements GatewayService {
  private state = { active: true, cleanups: new Set<() => Promise<void>>() };
  constructor(ctx: Context) {
    super(ctx, 'mono.gateway');
    ctx.effect(() => async () => {
      this.state.active = false;
      await Promise.allSettled([...this.state.cleanups].map(close => close()));
    });
  }

  async resolve(serviceId: string, options?: RequestOptions): Promise<Remote> {
    if (!this.state.active) throw new Error('Gateway has stopped');
    // Cordis traces this.ctx to the consumer, not the gateway provider.
    const ctx = this.ctx, transport = ctx.get('mono.connection') as ConnectionService;
    let active = true, remote: Remote | undefined;
    const close = ctx.effect(() => async () => {
      active = false;
      this.state.cleanups.delete(close);
      try { await remote?.close(); }
      catch (error) {
        // BuiltinRuntime revokes native identity before releasing JS effects.
        if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'PLUGIN_DISABLED') throw error;
      }
    });
    this.state.cleanups.add(close);
    try {
      remote = await createRemoteServices(transport).resolve(serviceId, options);
      if (!active || !this.state.active) {
        await remote.close();
        throw new Error('Gateway consumer has stopped');
      }
      return { ...remote, close };
    } catch (error) {
      await close();
      throw error;
    }
  }

  async call<T = unknown>(serviceId: string, method: string, params: unknown, options?: RemoteCallOptions): Promise<T> {
    const remote = await this.resolve(serviceId, options);
    try { return await remote.call<T>(method, params, options); }
    finally { await remote.close(); }
  }

  async subscribe(serviceId: string, topic: string, listener: (data: unknown) => void | Promise<void>, options?: RequestOptions) {
    const remote = await this.resolve(serviceId, options);
    try {
      const subscription = await remote.subscribe(topic, listener, options);
      const done = subscription.done.finally(() => remote.close());
      void done.catch(() => {});
      return { close: async () => { try { await subscription.close(); } finally { await remote.close(); } }, done };
    } catch (error) { await remote.close(); throw error; }
  }
}

export const name = 'mono.gateway-desktop';
export const inject = ['mono.connection'];
export function apply(ctx: Context) { new Gateway(ctx); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.gateway': GatewayService } }
