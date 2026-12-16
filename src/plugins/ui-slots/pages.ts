import type { Component } from 'vue';
import type { SlotProps } from '../../../packages/plugin-contracts/src/ui-slots';
import type { AppPageOutletProps, AppPageOutletEmits } from '../content/types/pageOutlet';
import { pageReplacementAddress, splitReplacementAddress, windowShellAddress } from './replacementAddress';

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
interface Replacement {
  readonly target: string;
  readonly id: string;
  readonly component: Component;
}
type RegisteredReplacement = Replacement & { readonly token: symbol };

export function createPageRegistry() {
  const windowShellOwner = {};
  const routes = new Map<string, PageRoute>();
  const addresses = new Map<string, PageRoute>();
  const listeners = new Set<() => void>();
  const replacementListeners = new Set<() => void>();
  const replacements = new Map<string, { entry: RegisteredReplacement; failed: boolean }>();
  const changed = () => { for (const listener of [...listeners]) listener(); };
  const replacementChanged = () => { for (const listener of [...replacementListeners]) listener(); };
  const replacementOwner = (address: string) => {
    if (address === windowShellAddress) return windowShellOwner;
    const parsed = splitReplacementAddress(address);
    return parsed && addresses.get(parsed.page);
  };
  return {
    register(route: PageRoute) {
      if (routes.has(route.key)) throw new Error('Page route already registered: ' + route.key);
      const address = pageReplacementAddress(route.key);
      if (address === windowShellAddress || addresses.has(address)) throw new Error('Page address already registered: ' + address);
      routes.set(route.key, route);
      addresses.set(address, route);
      changed();
      return () => {
        if (routes.get(route.key) !== route) return;
        for (const key of replacements.keys()) {
          if (replacementOwner(key) === route) replacements.delete(key);
        }
        routes.delete(route.key);
        addresses.delete(address);
        changed();
        replacementChanged();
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
    replacementOwner,
    subscribeReplacements(listener: () => void) {
      replacementListeners.add(listener); return () => { replacementListeners.delete(listener); };
    },
    registerReplacement(input: Replacement) {
      if (!replacementOwner(input.target)) throw new Error('Unknown replacement target: ' + input.target);
      if (!input.id || replacements.has(input.target)) throw new Error('A replacement is already registered: ' + input.target);
      const entry = Object.freeze({ ...input, token: Symbol(input.target) });
      const record = { entry, failed: false };
      replacements.set(input.target, record);
      replacementChanged();
      return () => {
        if (replacements.get(entry.target) !== record) return;
        replacements.delete(entry.target);
        replacementChanged();
      };
    },
    resolveReplacement(address: string) {
      const record = replacements.get(address);
      return record && !record.failed ? record.entry : undefined;
    },
    rejectReplacement(entry: RegisteredReplacement) {
      const record = replacements.get(entry.target);
      if (!record || record.entry !== entry || record.failed) return;
      record.failed = true;
      replacementChanged();
    },
    dispose() {
      routes.clear(); addresses.clear(); replacements.clear(); changed(); replacementChanged(); listeners.clear(); replacementListeners.clear();
    },
  };
}
export type PageRegistry = ReturnType<typeof createPageRegistry>;
