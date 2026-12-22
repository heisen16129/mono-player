import type { GatewayService, GatewayCallOptions, GatewayRequestOptions, GatewaySubscription, GatewaySubscriptionOptions } from '../../../packages/plugin-contracts/src/gateway';
import type { RemoteClient, RemoteImportDeclaration, RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import { HostCallError } from '../connection/client';
import { createRemoteId } from './id';

interface Entry {
  active: boolean;
  controller: AbortController;
  subscriptions: Set<GatewaySubscription>;
  closing?: Promise<void>;
}
const unavailable = () => new HostCallError('PLUGIN_DISABLED', 'Remote namespace is not mounted');
const aborted = () => new DOMException('Request aborted', 'AbortError');
const validName = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-zA-Z0-9_-]{0,63}$/.test(value) && !['constructor', 'prototype', '__proto__', 'then', 'toJSON'].includes(value);
function selection(value: unknown, limit: number): string[] {
  if (!Array.isArray(value) || value.length > limit || value.some(name => !validName(name)) || new Set(value).size !== value.length) throw new HostCallError('INVALID_ARGUMENT', 'Invalid Remote selection');
  return [...value];
}
function withLifetime<T>(lifetime: AbortSignal, signal: AbortSignal | undefined, execute: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (!signal || signal === lifetime) return execute(lifetime);
  const controller = new AbortController(), abort = () => controller.abort();
  lifetime.addEventListener('abort', abort, { once: true });
  signal.addEventListener('abort', abort, { once: true });
  if (lifetime.aborted || signal.aborted) abort();
  const cleanup = () => {
    signal.removeEventListener('abort', abort);
    lifetime.removeEventListener('abort', abort);
  };
  return Promise.resolve().then(() => execute(controller.signal)).finally(cleanup);
}

/** Materialize a declared namespace locally; only actual operations contact the host. */
export function createRemoteClient(gateway: GatewayService): RemoteClient {
  let active = true;
  let closing: Promise<void> | undefined;
  const entries = new Map<string, Entry>();
  const client = Object.create(null) as RemoteClient;
  const retire = (namespace: string, entry: Entry): Promise<void> => {
    entry.active = false;
    entry.controller.abort();
    if (entries.get(namespace) === entry) {
      entries.delete(namespace);
      delete (client as unknown as Record<string, unknown>)[namespace];
    }
    return entry.closing ??= Promise.allSettled([...entry.subscriptions].map(subscription => subscription.close())).then(() => {
      entry.subscriptions.clear();
    });
  };
  const mount = async <M extends string, E extends string = never>(input: RemoteImportDeclaration<M, E>, options?: GatewayRequestOptions): Promise<RemoteNamespace<M, E>> => {
    if (!active) throw unavailable();
    if (!input || Object.keys(input).some(key => !['namespace', 'methods', 'events', 'expectedProvider'].includes(key)) || typeof input.namespace !== 'string' || input.namespace.length > 128 || !input.namespace.split('.').every(part => /^[a-z0-9][a-z0-9-]*$/.test(part))) throw new HostCallError('INVALID_ARGUMENT', 'Invalid Remote namespace');
    const namespace = input.namespace;
    const methods = selection(input.methods, 64), events = selection(input.events ?? [], 32);
    if (!methods.length && !events.length) throw new HostCallError('INVALID_ARGUMENT', 'Remote selection is empty');
    if (entries.has(namespace)) throw new HostCallError('CONFLICT', 'Remote namespace is already mounted');
    if (options?.signal?.aborted) throw aborted();
    const expectedProvider = input.expectedProvider && {
      pluginId: input.expectedProvider.pluginId, instanceId: input.expectedProvider.instanceId, revision: input.expectedProvider.revision,
    };
    if (expectedProvider && Object.values(expectedProvider).some(value => typeof value !== 'string' || !value)) throw new HostCallError('INVALID_ARGUMENT', 'Invalid Remote provider identity');
    const entry: Entry = { active: true, controller: new AbortController(), subscriptions: new Set() };
    const ensure = () => { if (!active || !entry.active || entries.get(namespace) !== entry) throw unavailable(); };
    const run = async <T>(signal: AbortSignal | undefined, execute: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      ensure();
      const result = await withLifetime(entry.controller.signal, signal, current => {
        ensure();
        if (current.aborted) throw aborted();
        return execute(current);
      });
      ensure();
      return result;
    };
    const call = <T>(method: string, params: unknown, opts?: GatewayCallOptions) => run(opts?.signal, signal =>
      gateway.call<T>(namespace, method, params, { ...opts, signal, expectedProvider }));
    const status = (id: string) => run(undefined, signal => {
      if (!gateway.status) throw new HostCallError('UNSUPPORTED', 'Remote operation status is unavailable');
      return gateway.status(namespace, id, { signal });
    });

    const api = Object.create(null) as RemoteNamespace;
    for (const method of methods) Object.defineProperty(api, method, { enumerable: true, value: <T>(params: unknown, opts?: GatewayCallOptions) => call<T>(method, params, opts) });
    Object.defineProperties(api, {
      $subscribe: { value: async (topic: string, listener: (data: unknown) => void | Promise<void>, opts?: GatewaySubscriptionOptions) => {
        ensure();
        if (!events.includes(topic)) throw new HostCallError('PERMISSION_DENIED', 'Remote event was not imported');
        const subscription = await withLifetime(entry.controller.signal, opts?.signal, signal => {
          ensure();
          if (signal.aborted) throw aborted();
          return gateway.subscribe(namespace, topic, data => { if (active && entry.active) return listener(data); }, { ...opts, signal, expectedProvider });
        });
        if (!entry.active || !active) { await subscription.close(); throw unavailable(); }
        entry.subscriptions.add(subscription);
        void subscription.done.finally(() => entry.subscriptions.delete(subscription)).catch(() => {});
        return subscription;
      } },
      $start: { value: <T>(method: string, params: unknown, opts?: GatewayCallOptions) => {
        ensure();
        if (!methods.includes(method)) throw new HostCallError('PERMISSION_DENIED', 'Remote method was not imported');
        const id = opts?.operationId ?? createRemoteId(), controller = new AbortController();
        const result = withLifetime(controller.signal, opts?.signal, signal => Promise.resolve().then(() =>
          call<T>(method, params, { ...opts, operationId: id, signal })));
        void result.catch(() => {});
        return { operationId: id, result, cancel: () => controller.abort(), status: () => status(id) };
      } },
      $status: { value: status },
      $close: { value: () => retire(namespace, entry) },
    });
    Object.defineProperty(client, namespace, { configurable: true, enumerable: true, value: Object.freeze(api) });
    entries.set(namespace, entry);
    return api as RemoteNamespace<M, E>;
  };
  Object.defineProperties(client, {
    $mount: { value: mount },
    $unmount: { value: (namespace: string) => { const entry = entries.get(namespace); return entry ? retire(namespace, entry) : Promise.resolve(); } },
    $close: { value: () => closing ??= (async () => { active = false; await Promise.allSettled([...entries].map(([namespace, entry]) => retire(namespace, entry))); })() },
  });
  return client;
}
