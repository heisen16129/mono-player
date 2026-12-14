import type { GatewayService, GatewayHandle, GatewayCallOptions, GatewayRequestOptions } from '../../../packages/plugin-contracts/src/gateway';
import type { RemoteClient, RemoteImportDeclaration, RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import { HostCallError } from '../connection/client';

interface Entry {
  active: boolean;
  controller: AbortController;
  handle?: GatewayHandle;
  api?: RemoteNamespace;
  closing?: Promise<void>;
}
const unavailable = () => new HostCallError('PLUGIN_DISABLED', 'Remote namespace is not mounted');
const validName = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-zA-Z0-9_-]{0,63}$/.test(value) && !['constructor', 'prototype', '__proto__', 'then', 'toJSON'].includes(value);
function selection(value: unknown, limit: number): string[] {
  if (!Array.isArray(value) || value.length > limit || value.some(name => !validName(name)) || new Set(value).size !== value.length) throw new HostCallError('INVALID_ARGUMENT', 'Invalid Remote selection');
  return [...value];
}

/** Concrete namespace methods over authenticated handles; no Proxy or discovery. */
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
    return entry.closing ??= entry.handle?.close() ?? Promise.resolve();
  };
  const mount = <M extends string, E extends string = never>(input: RemoteImportDeclaration<M, E>, options?: GatewayRequestOptions): Promise<RemoteNamespace<M, E>> => {
    let namespace: string, methods: string[], events: string[];
    try {
      if (!active) throw unavailable();
      if (!input || Object.keys(input).some(key => !['namespace', 'methods', 'events', 'expectedProvider'].includes(key)) || typeof input.namespace !== 'string' || input.namespace.length > 128 || !input.namespace.split('.').every(part => /^[a-z0-9][a-z0-9-]*$/.test(part))) throw new HostCallError('INVALID_ARGUMENT', 'Invalid Remote namespace');
      namespace = input.namespace;
      methods = selection(input.methods, 64); events = selection(input.events ?? [], 32);
      if (!methods.length && !events.length) throw new HostCallError('INVALID_ARGUMENT', 'Remote selection is empty');
      if (entries.has(namespace)) throw new HostCallError('CONFLICT', 'Remote namespace is already mounted');
      if (options?.signal?.aborted) throw new DOMException('Request aborted', 'AbortError');
    } catch (error) { return Promise.reject(error); }
    const expectedProvider = input.expectedProvider ? { ...input.expectedProvider } : undefined;
    const entry: Entry = { active: true, controller: new AbortController() };
    entries.set(namespace, entry);
    const abort = () => entry.controller.abort();
    options?.signal?.addEventListener('abort', abort, { once: true });
    const ready = (async () => {
      try {
        const handle = await gateway.resolve(namespace, { ...options, signal: entry.controller.signal });
        entry.handle = handle;
        if (expectedProvider && (['pluginId', 'instanceId', 'revision'] as const).some(key => handle.descriptor.provider[key] !== expectedProvider[key]))
          throw new HostCallError('PLUGIN_DISABLED', 'Remote provider identity changed');
        if (!active || !entry.active || entry.controller.signal.aborted || entries.get(namespace) !== entry) {
          await handle.close();
          throw unavailable();
        }
        if (handle.descriptor.serviceId !== namespace || methods.some(method => !Object.hasOwn(handle.descriptor.methods, method)) || events.some(topic => !Object.hasOwn(handle.descriptor.events ?? {}, topic))) throw new HostCallError('PERMISSION_DENIED', 'Remote selection is unavailable');
        const ensure = () => { if (!active || !entry.active || entries.get(namespace) !== entry) throw unavailable(); };
        const api = Object.create(null) as RemoteNamespace;
        for (const method of methods) Object.defineProperty(api, method, { enumerable: true, value: async <T>(params: unknown, callOptions?: GatewayCallOptions): Promise<T> => {
          ensure(); const result = await handle.call<T>(method, params, callOptions); ensure(); return result;
        } });
        Object.defineProperties(api, {
          $subscribe: { value: async (topic: string, listener: (data: unknown) => void | Promise<void>, requestOptions?: import('../../../packages/plugin-contracts/src/gateway').GatewaySubscriptionOptions) => {
            ensure(); if (!events.includes(topic)) throw new HostCallError('PERMISSION_DENIED', 'Remote event was not imported');
            const subscription = await handle.subscribe(topic, data => { ensure(); return listener(data); }, requestOptions);
            if (!entry.active || !active) { await subscription.close(); throw unavailable(); }
            return subscription;
          } },
          $start: { value: <T>(method: string, params: unknown, callOptions?: GatewayCallOptions) => {
            ensure(); if (!methods.includes(method)) throw new HostCallError('PERMISSION_DENIED', 'Remote method was not imported');
            return handle.startCall<T>(method, params, callOptions);
          } },
          $status: { value: (id: string) => { ensure(); return handle.status(id); } },
          $close: { value: () => retire(namespace, entry) },
        });
        entry.api = Object.freeze(api);
        Object.defineProperty(client, namespace, { configurable: true, enumerable: true, value: entry.api });
        return entry.api as RemoteNamespace<M, E>;
      } catch (error) { await retire(namespace, entry); throw error; }
      finally { options?.signal?.removeEventListener('abort', abort); }
    })();
    void ready.catch(() => {});
    return ready;
  };
  Object.defineProperties(client, {
    $mount: { value: mount },
    $unmount: { value: (namespace: string) => { const entry = entries.get(namespace); return entry ? retire(namespace, entry) : Promise.resolve(); } },
    $close: { value: () => closing ??= (async () => { active = false; await Promise.allSettled([...entries].map(([namespace, entry]) => retire(namespace, entry))); })() },
  });
  return client;
}
