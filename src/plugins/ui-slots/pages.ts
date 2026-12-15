import type { Component } from 'vue';
import type { SlotProps } from '../../../packages/plugin-contracts/src/ui-slots';
import type { AppPageOutletProps, AppPageOutletEmits } from '../content/types/pageOutlet';

export interface PageContext {
  state: AppPageOutletProps;
  emit: <K extends keyof AppPageOutletEmits>(event: K, ...args: AppPageOutletEmits[K]) => void;
}
export interface PageSelection {
  key: string;
  props: SlotProps;
  children?: Record<string, PageSelection>;
}
export interface PageRoute {
  key: string;
  order?: number;
  replacement?: 'library-track-page';
  matches?: (context: PageContext) => boolean;
  resolve(context: PageContext, params: SlotProps): PageSelection;
}
interface TrackPageReplacement {
  readonly target: string;
  readonly id: string;
  readonly component: Component;
}

export function createPageRegistry() {
  const routes = new Map<string, PageRoute>();
  const listeners = new Set<() => void>();
  const replacementTargets = new Set<() => void>();
  const replacements = new Map<string, { entry: TrackPageReplacement; failed: boolean }>();
  const changed = () => { for (const listener of [...listeners]) listener(); };
  const targetChanged = () => { for (const listener of [...replacementTargets]) listener(); };
  const trackReplacementOwner = (key: string) => {
    const route = routes.get(key);
    return route?.replacement === 'library-track-page' ? route : undefined;
  };
  return {
    register(route: PageRoute) {
      if (routes.has(route.key)) throw new Error('Page route already registered: ' + route.key);
      routes.set(route.key, route);
      changed();
      if (route.replacement) targetChanged();
      return () => {
        if (routes.get(route.key) !== route) return;
        routes.delete(route.key);
        replacements.delete(route.key);
        changed();
        if (route.replacement) targetChanged();
      };
    },
    resolve(key: string, context: PageContext, params: SlotProps = {}): PageSelection {
      return routes.get(key)?.resolve(context, params) ?? { key, props: params };
    },
    select(context: PageContext): PageSelection | undefined {
      const route = [...routes.values()].sort((a, b) => (b.order ?? 0) - (a.order ?? 0))
        .find(route => route.matches?.(context));
      return route?.resolve(context, {});
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    trackReplacementOwner,
    subscribeReplacementTargets(listener: () => void) {
      replacementTargets.add(listener); return () => { replacementTargets.delete(listener); };
    },
    registerTrackReplacement(input: TrackPageReplacement) {
      const owner = trackReplacementOwner(input.target);
      if (!owner) throw new Error('Track page replacement is not open: ' + input.target);
      if (!input.id || replacements.has(input.target)) throw new Error('A replacement is already registered: ' + input.target);
      const entry = Object.freeze({ ...input });
      const record = { entry, failed: false };
      replacements.set(input.target, record);
      changed();
      return () => {
        if (replacements.get(entry.target) !== record) return;
        replacements.delete(entry.target);
        changed();
      };
    },
    resolveTrackReplacement(key: string | undefined, allowed: boolean | undefined) {
      if (!key || !allowed || !trackReplacementOwner(key)) return undefined;
      const record = replacements.get(key);
      return record && !record.failed ? record.entry : undefined;
    },
    rejectTrackReplacement(entry: TrackPageReplacement) {
      const record = replacements.get(entry.target);
      if (!record || record.entry !== entry || record.failed) return;
      record.failed = true;
      changed();
    },
    dispose() { routes.clear(); replacements.clear(); changed(); listeners.clear(); replacementTargets.clear(); },
  };
}
export type PageRegistry = ReturnType<typeof createPageRegistry>;
