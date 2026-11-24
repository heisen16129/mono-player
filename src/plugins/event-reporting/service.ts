import { Context } from '@deepseek-ai/cordis';
import { RecordingFacade } from '../otel/recording';
import type { ProductEvent } from '../../../packages/plugin-contracts/src/reporting';
import * as contract from '../../../packages/plugin-contracts/src/event-reporting-remote.json';
export class EventService extends RecordingFacade<ProductEvent> {
  constructor(ctx: Context) { super(ctx, 'mono.events', contract.serviceId, Object.keys(contract.methods)); }
}
