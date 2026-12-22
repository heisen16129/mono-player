import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { Context, Service } from '@deepseek-ai/cordis';
import type { DomainSpec, Domain, StorageDomain } from '../../../packages/plugin-contracts/src/storage-domain';
import type { StorageOwner } from '../../../packages/plugin-contracts/src/storage-kv';
import { storageBinding } from '../storage/context';
import { createDomainRegistry } from './model';
import type {} from '../storage/service';
import type {} from '../timer/service';
export { defineDomain, domainTable, DomainError } from './spec';

class Domains extends Service implements StorageDomain {
  private state = { active: true, registry: createDomainRegistry() };
  constructor(ctx: Context) {
    super(ctx, 'mono.storage-domain');
    ctx['mono.storage'].mountForm('domain', this);
    ctx.effect(() => async () => { this.state.active = false; await this.state.registry.dispose(); });
  }
  private owner(): StorageOwner {
    const ctx = this.ctx;
    return {
      active: () => this.state.active && (ctx.fiber.state === 1 || ctx.fiber.state === 2),
      effect: cleanup => { const release = ctx.effect(() => cleanup); return () => { void release(); }; },
      interval: callback => ctx.interval(callback, 1000),
      report: error => console.error('Storage domain listener failed', error),
    };
  }
  open<S extends DomainSpec>(spec: S): Promise<Domain<S>> {
    const ctx = this.ctx, binding = storageBinding(ctx), owner = { ...this.owner(), pluginId: binding.pluginId };
    const routes = binding.routing.domains;
    const backend = routes && Object.hasOwn(routes, spec.name) ? routes[spec.name] : binding.routing.defaultBackend;
    return this.state.registry.open(spec, {
      scope: binding.request, owner,
      connect: (onClose, owned) => ctx.get('mono.storage')!.connectBackend(backend, binding.request, { ...owned, onBackendClose: onClose }),
    });
  }

}
export const name = 'mono.storage-domain';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) { new Domains(ctx); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.storage-domain': StorageDomain } }
