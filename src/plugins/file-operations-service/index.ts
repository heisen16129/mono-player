import { registerFileOperationsUI } from './ui';
import type { Context } from '@deepseek-ai/cordis';
import type { FileOperations } from '../../../packages/plugin-contracts/src/file-operations';
import { Operations } from './service';
export const name = 'mono.file-operations-service';
export const inject = ['mono.remote-client', 'mono.timer'];
export function apply(ctx: Context) { new Operations(ctx); ctx.inject(['mono.slots'], registerFileOperationsUI); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.file-operations-service': FileOperations } }
