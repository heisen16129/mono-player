import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h, inject, provide, type Component, type InjectionKey, ref } from 'vue';
import type { RemoteContext } from './service';

const contextKey: InjectionKey<RemoteContext> = Symbol('mono.plugin.context');
export function withPluginContext(component: Component, ctx: Context | RemoteContext, methods: readonly string[] = []) {
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots, expose }) {
    const target=ref<Record<string,(...args:unknown[])=>unknown>>();
    if(methods.length)expose(Object.fromEntries(methods.map(name=>[name,(...args:unknown[])=>target.value?.[name]?.(...args)])));
    provide(contextKey, ctx as RemoteContext);
    return () => h(component, methods.length ? {...attrs,ref:target} : attrs, slots);
  } });
}
export function usePluginContext() {
  const ctx = inject(contextKey);
  if (!ctx) throw new Error('Plugin context is unavailable');
  return ctx;
}
