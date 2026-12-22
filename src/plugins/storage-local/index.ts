import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../storage/service';
import { createLocalStorageBackend } from './backend';

export const name = 'mono.storage-local';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  ctx['mono.storage'].registerBackend('local', createLocalStorageBackend());
  ctx.provide('mono.storage.backend.local', Object.freeze({ backend: 'local' }));
}
