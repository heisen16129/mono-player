import { Context, type Plugin } from '@deepseek-ai/cordis';
import { Loader, EntryGroup } from '@deepseek-ai/cordis-plugin-loader';
import { HostInclude } from './host-include';

/** Module code comes only from host admission, not a configurable URL or npm name. */
export class AuthorizedLoader extends Loader {
  private modules = new Map<string, Plugin<void>>();
  private include?: HostInclude;
  private locations = new Map<string, string>();
  private branches = new Map<string, Promise<HostInclude>>();

  constructor(context: Context) {
    super(context);
    this.internal = undefined;
  }

  override async import(name: string) {
    if (name === 'mono:root-include') return HostInclude;
    const plugin = this.modules.get(name);
    if (!plugin) throw new Error(`Plugin module has not been admitted: ${name}`);
    return plugin;
  }

  async initialize() {
    const options = { id: 'include', name: 'mono:root-include' };
    await this.create(options);
    const root = this.resolve('include');
    await root.fiber?.await();
    if (!(root.subtree instanceof HostInclude)) throw new Error('Root Include did not activate');
    this.include = root.subtree;
    this.branches.set('include', Promise.resolve(this.include));
  }

  get includeContext(): Context {
    if (!this.include) throw new Error('Root Include is not ready');
    return this.include.ctx;
  }

  async prepareInclude(path: string): Promise<HostInclude> {
    if (!this.include) throw new Error('Root Include is not ready');
    const parts = path.split(':');
    if (parts[0] !== 'include' || parts.length > 9 || parts.some(part => !/^[a-z0-9][a-z0-9._-]{0,127}$/.test(part))) throw new Error('Invalid host Include identity');
    const existing = this.branches.get(path);
    if (existing) return existing;
    const pending = (async () => {
      const id = parts.pop()!;
      const parent = await this.prepareInclude(parts.join(':'));
      if (parent.store[id]) throw new Error('Include identity conflicts with a plugin');
      const options = { id, name: 'mono:root-include' };
      parent.root.data.push(options);
      await parent.root.create(options);
      const entry = this.resolve(path);
      await entry.fiber?.await();
      if (!(entry.subtree instanceof HostInclude)) throw new Error('Nested Include did not activate');
      return entry.subtree;
    })();
    this.branches.set(path, pending);
    return pending;
  }

  contextFor(path: string): Context {
    const parent = path.slice(0, path.lastIndexOf(':'));
    const tree = this.resolve(parent).subtree;
    if (!(tree instanceof HostInclude)) throw new Error('Entry parent Include is unavailable');
    return tree.ctx;
  }

  fiber(id: string) {
    const path = this.locations.get(id);
    if (!path) return undefined;
    try { return this.resolve(path).fiber; } catch { return undefined; }
  }

  async mount(id: string, plugin: Plugin<void>, scope: Context, config?: Record<string, unknown>, path = `include:${id}`) {
    if (!this.include) throw new Error('Root Include is not ready');
    const localId = path.split(':').at(-1)!;
    const tree = this.resolve(path.slice(0, path.lastIndexOf(':'))).subtree;
    if (!(tree instanceof HostInclude)) throw new Error('Entry parent Include is unavailable');
    if (this.modules.has(id) || tree.store[localId]) throw new Error('Plugin entry already exists');
    this.modules.set(id, plugin);
    this.locations.set(id, path);
    // Each entry inherits its authenticated activation scope. Loader still owns
    // the single plugin Fiber and the shared tree's entry identity.
    const group = new EntryGroup(scope, tree);
    group.data = tree.root.data;
    const options = { id: localId, name: id, ...(config === undefined ? {} : { config }) };
    group.data.push(options);
    await group.create(options);
    const entry = this.resolve(path);
    if (!entry.fiber) throw new Error(`Plugin entry did not create a Fiber: ${id}`);
    return entry;
  }

  forget(id: string) {
    const path = this.locations.get(id);
    if (path) {
      const parent = this.resolve(path.slice(0, path.lastIndexOf(':'))).subtree;
      if (parent?.store[path.split(':').at(-1)!]) parent.remove(path.split(':').at(-1)!);
    }
    this.locations.delete(id);
    this.modules.delete(id);
  }

  async pruneIncludes(paths: readonly string[]) {
    const keep = new Set(['include', ...paths]);
    for (const path of [...this.branches.keys()].sort((a,b) => b.split(':').length-a.split(':').length)) {
      if (keep.has(path)) continue;
      const tree = await this.branches.get(path)!;
      if (Object.keys(tree.store).length) throw new Error('Cannot remove an Include with live child entries');
      const entry = this.resolve(path);
      await entry.fiber?.dispose();
      entry.parent.remove(entry.options.id!);
      this.branches.delete(path);
    }
  }
}
