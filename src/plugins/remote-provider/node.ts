import { createRemoteClient } from '../remote-client/client';
import type { RemoteClient, RemoteImportDeclaration } from '../../../packages/plugin-contracts/src/remote-client';
import type { GatewayService, GatewayRequestOptions } from '../../../packages/plugin-contracts/src/gateway';
import { Context, Service, type Fiber } from '@deepseek-ai/cordis';
import type { RemoteExportDeclaration, RemoteExporter } from '../../../packages/plugin-contracts/src/remote-export';
import type { ServiceExport } from '../../../packages/plugin-contracts/src';
import type { NodeCallContext } from '../../plugin-host/runtimes/node/host-api';

const name = (value: string) => /^[a-z][a-zA-Z0-9_-]{0,63}$/.test(value) && !['constructor', 'prototype', '__proto__', 'then', 'toJSON'].includes(value);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
interface Exposure {
  owner: Context;
  declaration: RemoteExportDeclaration;
  implementation: object;
  methods: Map<string, Function>;
}

export function createRemoteExports(expected: ServiceExport[], gateway?: GatewayService) {
  if (!Array.isArray(expected) || expected.length > 32 || expected.some(item => !item || typeof item.serviceId !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,127}$/.test(item.serviceId) || typeof item.version !== 'string') || new Set(expected.map(item => item.serviceId)).size !== expected.length) throw Error('CONTRACT');
  const declarations = new Map(expected.map(item => [item.serviceId, item.version]));
  const entries = new Map<string, Exposure>();
  let active = true, sealed = false;
  const clients = new Map<Fiber, RemoteClient>();
  function consumer(ctx: Context) {
    if (!active || !gateway || ![1, 2].includes(ctx.fiber.state)) throw Error('Remote consumer unavailable');
    let client = clients.get(ctx.fiber);
    if (!client) {
      client = createRemoteClient(gateway); clients.set(ctx.fiber, client);
      const owned = client; ctx.effect(() => async () => { clients.delete(ctx.fiber); await owned.$close(); });
    }
    return client;
  }
  class Exports extends Service implements RemoteExporter {
    $mount<M extends string,E extends string=never>(input:RemoteImportDeclaration<M,E>,options?:GatewayRequestOptions){return consumer(this.ctx).$mount(input,options);}
    $unmount(namespace:string){return consumer(this.ctx).$unmount(namespace);}
    $close(){return consumer(this.ctx).$close();}
    constructor(ctx: Context) { super(ctx, 'remote'); ctx.effect(() => () => { active = false; entries.clear(); }); }
    expose(input: RemoteExportDeclaration): () => Promise<void> {
      if (!active || sealed) throw Error('ACTIVATION');
      if (!object(input) || Object.keys(input).some(key => !['namespace', 'service', 'version', 'methods', 'events', 'mcp'].includes(key)) || typeof input.service !== 'string' || !input.service || input.service.length > 128 || !declarations.has(input.namespace) || declarations.get(input.namespace) !== input.version || entries.has(input.namespace) || !object(input.methods)) throw Error('CONTRACT');
      // Snapshot metadata once; the native host performs authoritative schema validation.
      const declaration = JSON.parse(JSON.stringify(input)) as RemoteExportDeclaration;
      const keys = Object.keys(declaration.methods);
      if (!keys.length || keys.length > 64 || keys.some(key => !name(key))) throw Error('CONTRACT');
      for (const method of Object.values(declaration.methods)) if (!object(method) || Object.keys(method).sort().join(',') !== 'input,output' || !object(method.input) || !object(method.output)) throw Error('SCHEMA');
      if (declaration.events && (!object(declaration.events) || Object.keys(declaration.events).length > 32 || Object.entries(declaration.events).some(([key, schema]) => !name(key) || !object(schema)))) throw Error('SCHEMA');
      const ctx = this.ctx, implementation = ctx.reflect._getImpl(declaration.service, false);
      // First implementation supports exporting only the caller's own service.
      if (!implementation || implementation.fiber !== ctx.fiber || !object(implementation.value)) throw Error('SERVICE');
      const methods = new Map<string, Function>();
      for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(implementation.value, key);
        if (typeof descriptor?.value !== 'function') throw Error('SERVICE');
        methods.set(key, descriptor.value);
      }
      const entry: Exposure = { owner: ctx, declaration, implementation: implementation.value, methods };
      entries.set(declaration.namespace, entry);
      return ctx.effect(() => () => { if (entries.get(declaration.namespace) === entry) entries.delete(declaration.namespace); });
    }
  }
  return {
    plugin: { name: 'mono.remote-exports', apply(ctx: Context) { new Exports(ctx); if(gateway)ctx.provide('mono.remote-client',true); } },
    seal() {
      if (entries.size !== declarations.size) throw Error('SERVICE');
      sealed = true;
      return expected.map(item => {
        const entry = entries.get(item.serviceId);
        if (!entry || entry.owner.fiber.state !== 2 || entry.owner.reflect._getImpl(entry.declaration.service)?.value !== entry.implementation) throw Error('SERVICE');
        const { methods, events, mcp } = entry.declaration;
        return JSON.parse(JSON.stringify({ ...item, methods, ...(events ? { events } : {}), ...(mcp ? { mcp } : {}) }));
      });
    },
    async call(namespace: string, method: string, params: unknown, context?: NodeCallContext) {
      const entry = entries.get(namespace), handler = entry?.methods.get(method);
      if (!active || !sealed || context?.signal.aborted || !entry || !handler || entry.owner.fiber.state !== 2 || entry.owner.reflect._getImpl(entry.declaration.service)?.value !== entry.implementation) throw Error('UNAVAILABLE');
      const target = entry.owner.get(entry.declaration.service);
      const value = await Reflect.apply(handler, target, [params, context]);
      if (!active || entries.get(namespace) !== entry || entry.owner.fiber.state !== 2 || entry.owner.reflect._getImpl(entry.declaration.service)?.value !== entry.implementation) throw Error('UNAVAILABLE');
      return value === undefined ? null : value;
    },
  };
}

declare module '@deepseek-ai/cordis' { interface Context { remote: RemoteExporter & RemoteClient } }
