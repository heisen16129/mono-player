import type { Context } from '@deepseek-ai/cordis';
import { createStorageClient } from './client';
import type {} from './service';

/** IO stays in Rust; backend plugins register the corresponding native adapter. */
export function createStorageBackendPlugin(backend: 'json' | 'sqlite' | 'memory') {
  return { name: `mono.storage-${backend}`, inject: ['mono.storage'], apply(ctx: Context) {
    ctx['mono.storage'].registerBackend(backend, { connect: createStorageClient });
    ctx.provide(`mono.storage.backend.${backend}`, Object.freeze({ backend }));
  } };
}
