import { Context } from '@deepseek-ai/cordis';
import { RecordingFacade } from '../otel/recording';
import type { ApplicationLog } from '../../../packages/plugin-contracts/src/reporting';
import * as contract from '../../../packages/plugin-contracts/src/log-reporting-remote.json';
export class LogService extends RecordingFacade<ApplicationLog> {
  constructor(ctx: Context) { super(ctx, 'mono.logs', contract.serviceId, Object.keys(contract.methods)); }
}
