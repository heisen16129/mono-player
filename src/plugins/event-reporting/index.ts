import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { EventService } from './service';
import type { EventReporting } from '../../../packages/plugin-contracts/src/reporting';
export const name = 'mono.event-reporting';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) { new EventService(ctx); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.events': EventReporting } }
