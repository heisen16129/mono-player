import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h, inject, provide, type Component, type InjectionKey } from 'vue';
import type { RemoteContext } from './service';

const contextKey: InjectionKey<RemoteContext> = Symbol('mono.plugin.context');
export function withPluginContext(component: Component, ctx: Context | RemoteContext) {
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    provide(contextKey, ctx as RemoteContext);
    return () => h(component, attrs, slots);
  } });
}
export function usePluginContext() {
  const ctx = inject(contextKey);
  if (!ctx) throw new Error('Plugin context is unavailable');
  return ctx;
}
