import type { Context } from '@deepseek-ai/cordis';

type Owner = { readonly id: string; readonly revision: string; readonly installOrder?: number };
const ownerKey = Symbol('mono.client.revision');
export function bindClientRevision(context: Context, owner: Owner): Context {
  return context.extend({ [ownerKey]: owner });
}
export function clientRevision(context: Context): Owner | undefined {
  return (context as Context & { [ownerKey]?: Owner })[ownerKey];
}

// Host-owned surfaces register once per live mount; no plugin API or persisted state.
type Surface = { owner(): Owner | undefined; capture(): (restored: boolean) => void };
type Handoff = { finish(restored: boolean): void };
const surfaces = new Set<Surface>();
const pending = new Map<string, { revision: string; handoff: Handoff }>();
const snapshots = new Map<Surface, (restored: boolean) => void>();

export function registerClientUpdateSurface(surface: Surface): () => void {
  surfaces.add(surface);
  return () => { surfaces.delete(surface); snapshots.get(surface)?.(false); };
}

export function beforeClientUpdate(id: string, previous: string, revision: string): Handoff | undefined {
  pending.get(id)?.handoff.finish(false);
  if (previous === revision) return;
  const saved = new Set<(restored: boolean) => void>();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const handoff: Handoff = {
    finish(restored) {
      if (pending.get(id)?.handoff === handoff) pending.delete(id);
      clearTimeout(timeout);
      for (const release of saved) release(restored);
    },
  };
  for (const surface of surfaces) {
    const owner = surface.owner();
    if (owner?.id !== id || owner.revision !== previous) continue;
    const restore = surface.capture();
    const release = (restored: boolean) => {
      snapshots.delete(surface);
      saved.delete(release);
      if (!saved.size) handoff.finish(false);
      restore(restored);
    };
    snapshots.set(surface, release);
    saved.add(release);
  }
  if (!saved.size) return;
  pending.set(id, { revision, handoff });
  timeout = setTimeout(() => handoff.finish(false), 60_000);
  return handoff;
}

export function finishClientUpdate(id: string, revision?: string, restored = false) {
  const update = pending.get(id);
  if (update && (!revision || update.revision === revision)) update.handoff.finish(restored);
}
