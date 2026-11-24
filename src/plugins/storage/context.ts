import { Context } from '@deepseek-ai/cordis';
import type { StorageTransport, StorageRouting } from '../../../packages/plugin-contracts/src/storage-kv';
const transportKey = Symbol('mono.storage.transport');
export interface StorageBinding { request: StorageTransport; routing: StorageRouting; pluginId?: string }
export function bindStorageTransport(ctx: Context, request: StorageTransport, routing: StorageRouting = { defaultBackend: 'sqlite' }, pluginId?: string): Context {
  const identity = pluginId ?? (ctx as Context & { [transportKey]?: StorageBinding })[transportKey]?.pluginId;
  return ctx.extend({ [transportKey]: { request, pluginId: identity, routing: { defaultBackend: routing.defaultBackend, domains: { ...routing.domains } } } });
}
export function storageBinding(ctx: Context): StorageBinding {
  const binding = (ctx as Context & { [transportKey]?: StorageBinding })[transportKey];
  if (!binding) throw new Error('Authenticated storage transport unavailable');
  return binding;
}
