import { Context, Service } from '@deepseek-ai/cordis';
import { createRemoteServices, requestRemoteCall, requestRemoteStatus, type RemoteCallOptions } from './services';
import type { RequestOptions } from '../connection/client';
import type { ConnectionService } from '../connection/service';
import { createRemoteEvents } from './events';
import type { GatewayService, GatewaySubscriptionOptions } from '../../../packages/plugin-contracts/src/gateway';
export type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';

type Remote = Awaited<ReturnType<ReturnType<typeof createRemoteServices>['resolve']>>;

export class Gateway extends Service implements GatewayService {
  private state = { active: true, cleanups: new Set<() => Promise<void>>() };
  constructor(ctx: Context) {
    super(ctx, 'mono.remote-client');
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
    if (!this.state.active) throw new Error('Gateway has stopped');
    // Keep the caller-bound connection used by resolve; the host authorizes
    // this call against the current provider and the requested method.
    const transport = this.ctx.get('mono.connection') as ConnectionService;
    const result = await requestRemoteCall<T>(transport, { serviceId }, method, params, options);
    if (!this.state.active) throw new Error('Gateway has stopped');
    return result;
  }

  async status(serviceId: string, operationId: string, options?: RequestOptions) {
    if (!this.state.active) throw new Error('Gateway has stopped');
    const transport = this.ctx.get('mono.connection') as ConnectionService;
    return requestRemoteStatus(transport, { serviceId }, operationId, options);
  }

  async subscribe(serviceId: string, topic: string, listener: (data: unknown) => void | Promise<void>, options?: GatewaySubscriptionOptions) {
    if (!this.state.active) throw new Error('Gateway has stopped');
    const ctx = this.ctx, transport = ctx.get('mono.connection') as ConnectionService;
    let active = true;
    const events = createRemoteEvents(transport, { serviceId }, undefined, () => active && this.state.active);
    const close = ctx.effect(() => async () => {
      active = false;
      this.state.cleanups.delete(close);
      await events.close(true);
    });
    this.state.cleanups.add(close);
    try {
      const subscription = await events.subscribe(topic, listener, options);
      const done = subscription.done.finally(() => close());
      void done.catch(() => {});
      return { activate: subscription.activate, close, done };
    } catch (error) { await close(); throw error; }
  }
}

declare module '@deepseek-ai/cordis' { interface Context { 'mono.remote-client': GatewayService } }
