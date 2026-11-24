import { Context, Service, type Fiber } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import type { RecordReceipt, ReportingStatus, RecordingService } from '../../../packages/plugin-contracts/src/reporting';
export class RecordingFacade<T> extends Service implements RecordingService<T> {
  private live = true;
  private clients = new WeakMap<Fiber, Promise<RemoteNamespace>>();
  constructor(ctx: Context, name: string, private namespace: string, private methods: string[]) {
    super(ctx, name); ctx.effect(() => () => { this.live = false; });
  }
  private async call<R>(method: string, params: unknown): Promise<R> {
    const ctx = this.ctx;
    const check = () => { if (!this.live || ![1, 2].includes(ctx.fiber.state)) throw Error('Recording service consumer has stopped'); };
    check();
    let client = this.clients.get(ctx.fiber);
    if (!client) {
      client = (ctx as RemoteContext).remote.$mount({ namespace: this.namespace, methods: this.methods });
      this.clients.set(ctx.fiber, client);
      void client.catch(() => { if (this.clients.get(ctx.fiber) === client) this.clients.delete(ctx.fiber); });
    }
    const remote = await client; check(); const value = await remote[method](params); check(); return value as R;
  }
  record(value: T) { return this.call<RecordReceipt>('record', value); }
  status() { return this.call<ReportingStatus>('status', {}); }
  flush() { return this.call<{ synced: boolean; networkDrained: boolean }>('flush', {}); }
}
