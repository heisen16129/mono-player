import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerFileOperationsUI } from './ui';
import type { Context } from '@deepseek-ai/cordis';
import type { FileOperations } from '../../../packages/plugin-contracts/src/file-operations';
import { Operations } from './service';
export const name = 'mono.file-operations-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) { new Operations(ctx); ctx.inject(['mono.slots'], registerFileOperationsUI); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.file-operations-ui': FileOperations } }
