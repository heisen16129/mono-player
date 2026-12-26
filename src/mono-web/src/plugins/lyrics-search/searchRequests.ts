export function createSearchRequests() {
  let revision = 0, active = true, pending = false;
  const listeners = new Set<() => void>();
  return { getSnapshot: () => revision,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    consume() { if(!active || !pending)return false;pending=false;return true; },
    open() { if (active) { pending=true;revision++; for (const listener of listeners) listener(); } },
    dispose() { active = false; pending=false;listeners.clear(); },
  };
}
