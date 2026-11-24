import type { Context } from '@deepseek-ai/cordis';
import { LogService } from './service';
import type { LogReporting } from '../../../packages/plugin-contracts/src/reporting';
export const name = 'mono.log-reporting';
export const inject = ['mono.remote-client'];
export function apply(ctx: Context) { new LogService(ctx); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.logs': LogReporting } }
