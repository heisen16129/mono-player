import { HOST_API_VERSION, type HostRequest } from '../../../packages/plugin-contracts/src';
import type { RemoteServiceDescriptor } from '../../../packages/plugin-contracts/src/remote';
import type { HostPackage } from '../package-management/packages';
import type { PageActivation } from './session';
import { createRemoteId } from '../../plugins/remote-client/id';

type Caller = Readonly<{ pluginId: string; title: string; revision?: string }>;
type Method = RemoteServiceDescriptor['methods'][string] & { invoke(value: unknown, caller: Caller, isLive: () => boolean): unknown };
export interface FrontendService {
  serviceId: string;
  version: string;
  methods: Record<string, Method>;
}

export type ScopedFrontendServices = FrontendService | readonly FrontendService[];

const providers = new Map<string, FrontendService>();

/** Only trusted UI modules register implementations; pages can only resolve/call their declared exports. */
export function registerFrontendPageService(service: FrontendService) {
  if (providers.has(service.serviceId)) throw new Error('Frontend page service is already registered');
  providers.set(service.serviceId, service);
  return () => { if (providers.get(service.serviceId) === service) providers.delete(service.serviceId); };
}

const failure = (code: string) => ({ code });
const object = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function compatible(version: string, range: string) {
  // Frontend page services use normal exact or caret versions, like builtin UI dependencies.
  const match = /^(\^)?(\d+)\.(\d+)\.(\d+)$/.exec(range.trim());
  if (!match) return false;
  if (!match[1]) return version === range.trim();
  const [major, minor, patch] = version.split('.').map(Number);
  const a = Number(match[2]), b = Number(match[3]), c = Number(match[4]);
  return major === a && (a > 0
    ? minor > b || minor === b && patch >= c
    : minor === b && (b > 0 ? patch >= c : patch === c));
}

export function createFrontendServiceTransport(
  requestNative: (activation: PageActivation, request: HostRequest) => Promise<unknown>,
  listPackages: () => Promise<HostPackage[]>,
  pageService?: ScopedFrontendServices,
) {
  type Grant = { service: FrontendService; caller: Caller };
  type Connection = { handles: Map<string, Grant>; resolving: Set<string> };
  const scoped = !pageService ? [] : 'serviceId' in pageService ? [pageService] : pageService;
  const provider = (id: string) => scoped.find(service => service.serviceId === id) ?? providers.get(id);
  const connections = new WeakMap<PageActivation, Connection>();
  return async function request(activation: PageActivation, input: HostRequest, isLive = () => false) {
    const params = object(input.params);
    if (!params) return requestNative(activation, input);
    const local = input.method === 'services.resolve' && typeof params.serviceId === 'string'
      ? provider(params.serviceId) : undefined;
    let connection = connections.get(activation);
    const handle = typeof params.handle === 'string' ? params.handle : '';
    const existing = connection?.handles.get(handle);

    const assertLive = () => { if (!isLive()) throw failure('PLUGIN_DISABLED'); };
    async function authorize() {
      assertLive();
      // Check current grants on the real page instance, not plugin-supplied metadata.
      const descriptor = object(await requestNative(activation, {
        apiVersion: HOST_API_VERSION, requestId: input.requestId, method: 'host.describe', params: {},
      }));
      assertLive();
      if (descriptor?.pluginId !== activation.pluginId || descriptor.instanceId !== activation.instanceId ||
          !Array.isArray(descriptor.permissions) || !descriptor.permissions.includes('services.call')) {
        throw failure('PERMISSION_DENIED');
      }
      return descriptor.permissions as unknown[];
    }

    if (local) {
      if (Object.keys(params).join(',') !== 'serviceId') throw failure('INVALID_ARGUMENT');
      connection ??= { handles: new Map(), resolving: new Set() };
      connections.set(activation, connection);
      const state = connection;
      if (state.resolving.has(local.serviceId)) throw failure('CONFLICT');
      state.resolving.add(local.serviceId);
      try {
        const permissions = await authorize();
        const methods = Object.fromEntries(Object.entries(local.methods)
          .filter(([, method]) => method.permissions.every(permission => permissions.includes(permission)))
          .map(([name, method]) => [name, { input: method.input, output: method.output, permissions: method.permissions }]));
        if (!Object.keys(methods).length) throw failure('PERMISSION_DENIED');
        // Resolve only when used, via the installed manifest, not once per frame at startup.
        if (state.handles.size >= 32) throw failure('CONFLICT');
        const pkg = (await listPackages()).find(item => item.manifest.id === activation.pluginId &&
          item.revision === activation.packageRevision && item.desired === 'enabled');
        assertLive();
        const required = pkg?.manifest.modules.find(module => module.id === activation.moduleId)
          ?.requires?.find(declaration => declaration.serviceId === local.serviceId);
        if (!required || !pkg) throw failure('PERMISSION_DENIED');
        if (!compatible(local.version, required.version)) throw failure('UNSUPPORTED');
        if (provider(local.serviceId) !== local) throw failure('SERVICE_UNAVAILABLE');
        const id = createRemoteId();
        state.handles.set(id, { service: local, caller: { pluginId: pkg.manifest.id, title: pkg.manifest.name, revision: pkg.revision } });
        return {
          handle: id, serviceId: local.serviceId, version: local.version,
          provider: { pluginId: local.serviceId, instanceId: '', revision: '', moduleId: 'frontend', runtime: 'trusted-web' },
          methods,
        } satisfies RemoteServiceDescriptor;
      } finally { state.resolving.delete(local.serviceId); }
    }

    if (existing && connection) {
      assertLive();
      if (input.method === 'services.release') {
        if (Object.keys(params).join(',') !== 'handle') throw failure('INVALID_ARGUMENT');
        connection.handles.delete(handle);
        return null;
      }
      if (input.method !== 'services.call') throw failure('UNSUPPORTED');
      if (Object.keys(params).sort().join(',') !== 'handle,method,params' || typeof params.method !== 'string') throw failure('INVALID_ARGUMENT');
      const method = Object.hasOwn(existing.service.methods, params.method) ? existing.service.methods[params.method] : undefined;
      if (!method) throw failure('NOT_FOUND');
      const permissions = await authorize();
      if (!method.permissions.every(permission => permissions.includes(permission))) throw failure('PERMISSION_DENIED');
      if (provider(existing.service.serviceId) !== existing.service || connection.handles.get(handle) !== existing) {
        throw failure('PLUGIN_DISABLED');
      }
      assertLive();
      return await method.invoke(params.params, existing.caller, isLive) ?? null;
    }

    return requestNative(activation, input);
  };
}
