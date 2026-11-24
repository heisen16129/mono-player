import type { HmrHost } from '../../plugin-host/hmr-context';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key])).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}

/** Reads are serialized; disposal discards late results and never awaits its own reload. */
export function createHmrController(host: HmrHost, report: (error?: unknown) => void) {
  let active = true, baseline = host.initial === undefined ? undefined : canonical(host.initial), pending: Promise<void> | undefined;
  let requested = false, reported = false, dirty = false;
  const reload = (reason: 'configuration' | 'code') => {
    if (!active || requested) return;
    requested = true;
    const failed = (error?: unknown) => { if (active) { requested = false; report(error); } };
    try { void Promise.resolve(host.reload(reason)).then(result => {
      if (active && result && result.applied === true) {
        baseline = canonical(result.snapshot); requested = false;
        if (dirty) void check();
      }
    }, failed); }
    catch { failed(); }
  };
  function check(): Promise<void> {
    if (!active) return Promise.resolve();
    dirty = true;
    if (requested) return Promise.resolve();
    if (pending) return pending;
    return pending = (async () => {
      try {
        do {
          dirty = false;
          try {
            const snapshot = canonical(await Promise.resolve().then(() => host.read()));
            if (!active) return;
            reported = false;
            if (baseline === undefined) baseline = snapshot;
            else if (baseline !== snapshot) reload('configuration');
          } catch (error) {
            if (active && !reported) { reported = true; report(error); }
          }
        } while (active && dirty && !requested);
      } finally { pending = undefined; }
    })();
  }
  return {
    check,
    codeChanged() { reload('code'); },
    dispose() { active = false; },
  };
}
