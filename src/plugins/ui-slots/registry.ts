import type {
  SlotContribution, SlotDeclaration, SlotDiagnostic, SlotEntry, SlotOwner,
  SlotProps, SlotRegistry, SlotTarget,
} from '../../../packages/plugin-contracts/src/ui-slots';

interface Entry { contribution: SlotContribution; owner: SlotOwner; sequence: number; children: string[] }
interface Declaration { spec: SlotDeclaration; owner?: SlotOwner; entries: Entry[]; target: SlotTarget }
interface Waiter { callback: (target: SlotTarget) => () => void; cleanup?: () => void }

const applicationOwners = new WeakMap<SlotRegistry, SlotOwner>();

/** Only trusted host renderer code obtains the application's opaque owner. */
export function applicationSlotOwner(registry: SlotRegistry) {
  return applicationOwners.get(registry);
}

export function createSlotRegistry(appSlots?: Readonly<Record<string, SlotDeclaration>>): SlotRegistry {
  const appOwner = appSlots && Object.freeze({ token: Symbol('mono.app-host') });
  const declarations = new Map<string, Declaration>();
  const owners = new Map<SlotOwner, Entry>();
  const waiters = new Map<string, Set<Waiter>>();
  const listeners = new Set<() => void>();
  let sequence = 0;
  let disposed = false;
  let depth = 0;
  let dirty = false;

  function mutate<T>(action: () => T): T {
    depth++;
    try { return action(); }
    finally {
      depth--;
      if (!depth && dirty) {
        dirty = false;
        for (const listener of [...listeners]) listener();
      }
    }
  }
  function changed() { dirty = true; }
  function cleanupAll(actions: (() => void)[]) {
    const errors: unknown[] = [];
    for (const action of actions) { try { action(); } catch (error) { errors.push(error); } }
    if (errors.length) throw new AggregateError(errors, 'Slot cleanup failed');
  }
  function assertLive() { if (disposed) throw new Error('Slot registry has stopped'); }
  function declare(name: string, spec: SlotDeclaration, owner?: SlotOwner): Declaration {
    if (!name || declarations.has(name)) throw new Error(`Slot already declared or invalid: ${name}`);
    if (!['single', 'list', 'keyed', 'chain'].includes(spec.kind)) throw new Error(`Invalid slot kind: ${name}`);
    const declaration: Declaration = {
      spec: { ...spec }, owner, entries: [],
      target: { register: contribution => {
        assertLive();
        if (declarations.get(name) !== declaration) throw new Error(`Slot declaration has expired: ${name}`);
        return register(name, declaration, contribution);
      } },
    };
    declarations.set(name, declaration);
    try {
      for (const waiter of [...(waiters.get(name) ?? [])]) waiter.cleanup = waiter.callback(declaration.target);
    } catch (error) {
      withdraw(name, declaration);
      throw error;
    }
    changed();
    return declaration;
  }
  function withdraw(name: string, declaration: Declaration) {
    if (declarations.get(name) !== declaration) return;
    // Remove the declaration first so retained targets cannot register during cleanup.
    declarations.delete(name);
    const cleanups: (() => void)[] = [];
    for (const waiter of [...(waiters.get(name) ?? [])]) {
      const cleanup = waiter.cleanup;
      waiter.cleanup = undefined;
      if (cleanup) cleanups.push(cleanup);
    }
    changed();
    cleanupAll([...cleanups, ...declaration.entries.map(entry => () => remove(declaration, entry))]);
  }
  function remove(declaration: Declaration, entry: Entry) {
    if (!owners.delete(entry.owner)) return;
    const cleanups: (() => void)[] = [];
    for (const name of entry.children) {
      const child = declarations.get(name);
      if (child?.owner === entry.owner) cleanups.push(() => withdraw(name, child));
    }
    const index = declaration.entries.indexOf(entry);
    if (index >= 0) declaration.entries.splice(index, 1);
    changed();
    cleanupAll(cleanups);
  }
  function register(name: string, declaration: Declaration, input: SlotContribution): () => void {
    return mutate(() => {
      if (input.kind !== declaration.spec.kind) throw new Error(`Slot kind mismatch: ${name}`);
      if (input.kind === 'list' && (!input.id || declaration.entries.some(e => e.contribution.kind === 'list' && e.contribution.id === input.id))) {
        throw new Error(`Invalid or duplicate slot id: ${name}`);
      }
      if (input.kind === 'keyed' && (!input.key || declaration.entries.some(e => e.contribution.kind === 'keyed' && e.contribution.key === input.key))) {
        throw new Error(`Invalid or duplicate slot key: ${name}`);
      }
      if (input.kind === 'chain' && typeof input.select !== 'function') throw new Error(`Missing slot selector: ${name}`);
      if ('priority' in input && input.priority !== undefined && !Number.isFinite(input.priority)) throw new Error(`Invalid priority: ${name}`);
      if ('order' in input && input.order !== undefined && !Number.isFinite(input.order)) throw new Error(`Invalid order: ${name}`);
      const children = Object.entries(input.children ?? {});
      for (const [child] of children) if (!child || declarations.has(child)) throw new Error(`Slot already declared or invalid: ${child}`);
      const contribution = { ...input, bindings: Object.freeze({ ...input.bindings }) } as SlotContribution;
      const entry: Entry = { contribution, owner: Object.freeze({ token: Symbol(name) }), sequence: sequence++, children: [] };
      owners.set(entry.owner, entry);
      declaration.entries.push(entry);
      try {
        for (const [child, spec] of children) {
          entry.children.push(child);
          declare(child, spec, entry.owner);
        }
      } catch (error) { remove(declaration, entry); throw error; }
      changed();
      return () => mutate(() => remove(declaration, entry));
    });
  }
  function select(declaration: Declaration, props: SlotProps, key?: string): SlotEntry[] {
    const entries = [...declaration.entries];
    const kind = declaration.spec.kind;
    if (kind === 'list') entries.sort((a, b) => {
      const left = a.contribution, right = b.contribution;
      return (left.kind === 'list' ? left.order ?? 0 : 0) - (right.kind === 'list' ? right.order ?? 0 : 0) || a.sequence - b.sequence;
    });
    else entries.sort((a, b) => {
      const left = a.contribution, right = b.contribution;
      return ('priority' in right ? right.priority ?? 0 : 0) - ('priority' in left ? left.priority ?? 0 : 0) || a.sequence - b.sequence;
    });
    const result: SlotEntry[] = [];
    for (const entry of entries) {
      const contribution = entry.contribution;
      if (contribution.kind === 'keyed' && contribution.key !== key) continue;
      const selected = contribution.kind === 'chain' ? contribution.select(props) : {};
      if (selected === null) continue;
      result.push({ owner: entry.owner, ...(contribution.kind === "list" ? { id: contribution.id } : {}), component: contribution.component, bindings: { ...(contribution.inheritSlotProps === false ? {} : props), ...selected, ...contribution.bindings } });
      if (kind !== 'list') break;
    }
    return result;
  }

  mutate(() => {
    declare('root', { kind: 'single' });
    if (appOwner && appSlots) {
      for (const [name, spec] of Object.entries(appSlots)) declare(name, spec, appOwner);
    }
  });
  const registry: SlotRegistry = {
    whenDeclared(name, callback) {
      assertLive();
      return mutate(() => {
        const waiter: Waiter = { callback };
        let set = waiters.get(name);
        if (!set) waiters.set(name, set = new Set());
        set.add(waiter);
        try {
          const declaration = declarations.get(name);
          if (declaration) waiter.cleanup = callback(declaration.target);
        } catch (error) { set.delete(waiter); if (!set.size) waiters.delete(name); throw error; }
        changed();
        return () => mutate(() => {
          if (!set.delete(waiter)) return;
          if (!set.size) waiters.delete(name);
          const cleanup = waiter.cleanup;
          waiter.cleanup = undefined;
          cleanup?.();
          changed();
        });
      });
    },
    kindOf(name) { return declarations.get(name)?.spec.kind; },
    register(name, contribution) {
      assertLive();
      const declaration = declarations.get(name);
      if (!declaration) throw new Error(`Slot has not been declared: ${name}`);
      return declaration.target.register(contribution);
    },
    has(name, key) {
      if (disposed) return false;
      return declarations.get(name)?.entries.some(entry => key === undefined
        || (entry.contribution.kind === 'keyed' && entry.contribution.key === key)) ?? false;
    },
    resolveRoot(props = {}) {
      assertLive();
      return select(declarations.get('root')!, props);
    },
    resolve(owner, name, props = {}, key) {
      assertLive();
      const declaration = declarations.get(name);
      if ((!owners.has(owner) && (!appOwner || owner !== appOwner)) || !declaration || declaration.owner !== owner) throw new Error(`Slot rendering is not authorized: ${name}`);
      return select(declaration, props, key);
    },
    subscribe(listener) { assertLive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    diagnostics() {
      const names = new Set([...declarations.keys(), ...waiters.keys()]);
      return [...names].map((name): SlotDiagnostic => ({ name, kind: declarations.get(name)?.spec.kind,
        contributions: declarations.get(name)?.entries.length ?? 0,
        waiting: [...(waiters.get(name) ?? [])].filter(waiter => !waiter.cleanup).length }));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      applicationOwners.delete(registry);
      mutate(() => {
        try { cleanupAll([...declarations].map(([name, declaration]) => () => withdraw(name, declaration))); }
        finally { waiters.clear(); listeners.clear(); }
      });
    },
  };
  if (appOwner) applicationOwners.set(registry, appOwner);
  return registry;
}
