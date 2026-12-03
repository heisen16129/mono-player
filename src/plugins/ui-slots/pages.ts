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
  matches?: (context: PageContext) => boolean;
  resolve(context: PageContext, params: SlotProps): PageSelection;
}
export function createPageRegistry() {
  const routes = new Map<string, PageRoute>();
  const listeners = new Set<() => void>();
  const changed = () => { for (const listener of [...listeners]) listener(); };
  return {
    register(route: PageRoute) {
      if (routes.has(route.key)) throw new Error('Page route already registered: ' + route.key);
      routes.set(route.key, route);
      changed();
      return () => { if (routes.get(route.key) === route) { routes.delete(route.key); changed(); } };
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
    dispose() { routes.clear(); changed(); listeners.clear(); },
  };
}
export type PageRegistry = ReturnType<typeof createPageRegistry>;
